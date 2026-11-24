-- Migration: 20240401000006_sales_billing_and_cost_conservation.sql
-- Description: Finished goods FIFO cost layer conservation, sales orders, atomic approval/invoicing, dispatch, payments, credit notes, and physical returns
-- Author: Engineering Team

-- 1. ADD COST CONSERVATION COLUMNS TO INVENTORY COST LAYERS
ALTER TABLE public.inventory_cost_layers 
ADD COLUMN IF NOT EXISTS total_cost_paisa BIGINT NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS remaining_cost_paisa BIGINT NOT NULL DEFAULT 0;

-- Backfill existing cost layers with exact total cost
UPDATE public.inventory_cost_layers
SET total_cost_paisa = ROUND(initial_qty * unit_cost_paisa),
    remaining_cost_paisa = ROUND(remaining_qty * unit_cost_paisa)
WHERE total_cost_paisa = 0 AND unit_cost_paisa > 0;

-- 2. SALES INVOICE COST ALLOCATIONS TABLE
-- Tracks exact FIFO layer cost depletion per dispatched sales invoice
CREATE TABLE IF NOT EXISTS public.sales_invoice_cost_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sales_invoice_id UUID NOT NULL REFERENCES public.sales_invoices(id) ON DELETE RESTRICT,
    item_id UUID NOT NULL REFERENCES public.items(id),
    cost_layer_id UUID NOT NULL REFERENCES public.inventory_cost_layers(id) ON DELETE RESTRICT,
    quantity_consumed NUMERIC(12,4) NOT NULL,
    unit unit_type NOT NULL,
    allocated_cost_paisa BIGINT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sica_invoice ON public.sales_invoice_cost_allocations(sales_invoice_id);
CREATE INDEX IF NOT EXISTS idx_sica_layer ON public.sales_invoice_cost_allocations(cost_layer_id);

ALTER TABLE public.sales_invoice_cost_allocations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "sales_invoice_cost_allocations_select" ON public.sales_invoice_cost_allocations
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'salesman'));

-- 3. UPDATE STOCK BALANCES VIEW FOR EXACT COST CONSERVATION
CREATE OR REPLACE VIEW public.view_stock_balances AS
SELECT 
    i.id AS item_id,
    i.code AS item_code,
    i.name AS item_name,
    i.category,
    i.canonical_unit,
    COALESCE(SUM(l.quantity_delta), 0) AS on_hand_qty,
    COALESCE(layer_val.total_valuation_paisa, 0) AS total_valuation_paisa
FROM public.items i
LEFT JOIN public.inventory_ledger l ON l.item_id = i.id
LEFT JOIN (
    SELECT 
        item_id, 
        SUM(remaining_cost_paisa) AS total_valuation_paisa
    FROM public.inventory_cost_layers
    WHERE remaining_qty > 0
    GROUP BY item_id
) layer_val ON layer_val.item_id = i.id
GROUP BY i.id, i.code, i.name, i.category, i.canonical_unit, layer_val.total_valuation_paisa;

-- 4. UPDATE PURCHASE RECORDING RPC TO POPULATE COST CONSERVATION COLUMNS
CREATE OR REPLACE FUNCTION public.rpc_record_purchase(
    p_vendor_id UUID,
    p_vendor_invoice_no VARCHAR,
    p_invoice_date DATE,
    p_items JSONB -- Array of {item_id, quantity, unit, rate_paisa, gst_rate_percent}
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role app_role;
    v_invoice_id UUID := gen_random_uuid();
    v_item JSONB;
    v_item_id UUID;
    v_input_qty NUMERIC(12,4);
    v_canonical_qty NUMERIC(12,4);
    v_unit unit_type;
    v_canonical_unit unit_type;
    v_rate_paisa BIGINT;
    v_gst_rate NUMERIC(5,2);
    v_taxable_paisa BIGINT;
    v_gst_paisa BIGINT;
    v_line_total_paisa BIGINT;
    v_total_taxable_paisa BIGINT := 0;
    v_total_gst_paisa BIGINT := 0;
    v_grand_total_paisa BIGINT := 0;
    v_ledger_id UUID;
BEGIN
    -- Security: Validate authenticated caller identity and role
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role != 'admin' THEN
        RAISE EXCEPTION 'Access denied: Only administrators can record purchases. Caller role: %', v_caller_role;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.vendors WHERE id = p_vendor_id) THEN
        RAISE EXCEPTION 'Vendor does not exist: %', p_vendor_id;
    END IF;

    -- Create Purchase Invoice Header
    INSERT INTO public.purchase_invoices (
        id, vendor_id, vendor_invoice_no, invoice_date,
        taxable_amount_paisa, gst_amount_paisa, total_amount_paisa,
        status, created_by
    ) VALUES (
        v_invoice_id, p_vendor_id, p_vendor_invoice_no, p_invoice_date,
        0, 0, 0, 'POSTED', v_caller_id
    );

    -- Process Line Items
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_item_id := (v_item->>'item_id')::UUID;
        v_input_qty := (v_item->>'quantity')::NUMERIC;
        v_unit := (v_item->>'unit')::unit_type;
        v_rate_paisa := (v_item->>'rate_paisa')::BIGINT;
        v_gst_rate := COALESCE((v_item->>'gst_rate_percent')::NUMERIC, 5.00);

        SELECT canonical_unit INTO v_canonical_unit FROM public.items WHERE id = v_item_id;
        v_canonical_qty := public.convert_to_canonical_unit(v_item_id, v_input_qty, v_unit);

        v_taxable_paisa := ROUND(v_canonical_qty * v_rate_paisa);
        v_gst_paisa := ROUND(v_taxable_paisa * (v_gst_rate / 100.0));
        v_line_total_paisa := v_taxable_paisa + v_gst_paisa;

        v_total_taxable_paisa := v_total_taxable_paisa + v_taxable_paisa;
        v_total_gst_paisa := v_total_gst_paisa + v_gst_paisa;
        v_grand_total_paisa := v_grand_total_paisa + v_line_total_paisa;

        -- 1. Insert Purchase Invoice Line Item
        INSERT INTO public.purchase_invoice_items (
            purchase_invoice_id, item_id, quantity, unit,
            rate_paisa, taxable_amount_paisa, gst_rate_percent,
            gst_amount_paisa, total_amount_paisa
        ) VALUES (
            v_invoice_id, v_item_id, v_canonical_qty, v_canonical_unit,
            v_rate_paisa, v_taxable_paisa, v_gst_rate,
            v_gst_paisa, v_line_total_paisa
        );

        -- 2. Insert Inward Stock Movement to Inventory Ledger
        v_ledger_id := gen_random_uuid();
        INSERT INTO public.inventory_ledger (
            id, item_id, movement_type, quantity_delta, unit,
            unit_cost_paisa, total_cost_paisa,
            purchase_invoice_id, created_by, remarks
        ) VALUES (
            v_ledger_id, v_item_id, 'PURCHASE_RECEIPT', v_canonical_qty, v_canonical_unit,
            v_rate_paisa, v_taxable_paisa,
            v_invoice_id, v_caller_id, 'Purchase receipt: ' || p_vendor_invoice_no
        );

        -- 3. Create FIFO Cost Layer with Cost Conservation
        INSERT INTO public.inventory_cost_layers (
            item_id, source_ledger_id, initial_qty, remaining_qty,
            unit, unit_cost_paisa, total_cost_paisa, remaining_cost_paisa, created_at
        ) VALUES (
            v_item_id, v_ledger_id, v_canonical_qty, v_canonical_qty,
            v_canonical_unit, v_rate_paisa, v_taxable_paisa, v_taxable_paisa, p_invoice_date::TIMESTAMPTZ
        );
    END LOOP;

    -- Update Header Totals
    UPDATE public.purchase_invoices 
    SET taxable_amount_paisa = v_total_taxable_paisa,
        gst_amount_paisa = v_total_gst_paisa,
        total_amount_paisa = v_grand_total_paisa
    WHERE id = v_invoice_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'purchase_invoice_id', v_invoice_id,
        'taxable_amount_paisa', v_total_taxable_paisa,
        'gst_amount_paisa', v_total_gst_paisa,
        'total_amount_paisa', v_grand_total_paisa
    );
END;
$$;

-- 5. UPDATE PRODUCTION RUN RPC WITH EXACT COST CONSERVATION
CREATE OR REPLACE FUNCTION public.rpc_post_production_run(
    p_bom_id UUID,
    p_run_date DATE,
    p_inputs JSONB, -- Array of {item_id, actual_qty, unit}
    p_output_qty NUMERIC,
    p_damaged_pouches NUMERIC,
    p_cartons_used NUMERIC,
    p_labour_cost_paisa BIGINT,
    p_power_fuel_cost_paisa BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role app_role;
    v_bom RECORD;
    v_run_id UUID := gen_random_uuid();
    v_run_no VARCHAR(50);
    v_seq INT;
    v_yield_var_pct NUMERIC(6,2);
    v_is_yield_flagged BOOLEAN;
    
    v_input JSONB;
    v_item_id UUID;
    v_input_qty NUMERIC(12,4);
    v_input_unit unit_type;
    v_canonical_qty NUMERIC(12,4);
    v_std_qty NUMERIC(12,4);
    v_cons_var_pct NUMERIC(6,2);
    v_is_cons_flagged BOOLEAN;
    
    v_layer RECORD;
    v_needed_qty NUMERIC(12,4);
    v_consume_qty NUMERIC(12,4);
    v_layer_cost_paisa BIGINT;
    v_item_mat_cost_paisa BIGINT;
    v_total_material_cost_paisa BIGINT := 0;
    
    v_pouch_id UUID;
    v_pouch_canonical_unit unit_type;
    v_pouch_total_qty NUMERIC(12,4);
    v_pouch_cost_paisa BIGINT := 0;
    v_pouch_std_qty NUMERIC(12,4);
    v_pouch_var_pct NUMERIC(6,2);
    
    v_carton_id UUID;
    v_carton_canonical_unit unit_type;
    v_carton_cost_paisa BIGINT := 0;
    v_carton_std_qty NUMERIC(12,4);
    v_carton_var_pct NUMERIC(6,2);
    
    v_total_run_cost_paisa BIGINT;
    v_cost_per_packet_paisa BIGINT;
    v_fg_ledger_id UUID;
    v_ledger_id UUID;
BEGIN
    -- 1. Security Check
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role NOT IN ('production', 'admin') THEN
        RAISE EXCEPTION 'Access denied: Only production supervisors or administrators can post production runs. Caller role: %', v_caller_role;
    END IF;

    -- 2. Fetch BOM Header
    SELECT * INTO v_bom FROM public.bill_of_materials WHERE id = p_bom_id AND is_active = TRUE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active Bill of Materials not found: %', p_bom_id;
    END IF;

    -- 3. Generate Sequential Run Number
    SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.production_runs;
    v_run_no := 'RUN-' || TO_CHAR(p_run_date, 'YYYY') || '-' || LPAD(v_seq::TEXT, 4, '0');

    -- 4. Calculate Yield Variance
    v_yield_var_pct := ROUND(((p_output_qty - v_bom.expected_output_qty) / v_bom.expected_output_qty) * 100.0, 2);
    v_is_yield_flagged := ABS(v_yield_var_pct) > v_bom.tolerance_percent;

    -- 5. Insert Production Run Header
    INSERT INTO public.production_runs (
        id, run_no, bom_id, run_date,
        expected_output_qty, actual_output_qty,
        yield_variance_percent, is_yield_flagged,
        labour_cost_paisa, power_fuel_cost_paisa,
        material_cost_paisa, total_run_cost_paisa, cost_per_packet_paisa,
        status, created_by
    ) VALUES (
        v_run_id, v_run_no, p_bom_id, p_run_date,
        v_bom.expected_output_qty, p_output_qty,
        v_yield_var_pct, v_is_yield_flagged,
        p_labour_cost_paisa, p_power_fuel_cost_paisa,
        0, 0, 0, 'COMPLETED', v_caller_id
    );

    -- 6. Process Raw Material Inputs & FIFO Layer Allocations
    FOR v_input IN SELECT * FROM jsonb_array_elements(p_inputs)
    LOOP
        v_item_id := (v_input->>'item_id')::UUID;
        v_input_qty := (v_input->>'actual_qty')::NUMERIC;
        v_input_unit := (v_input->>'unit')::unit_type;
        v_canonical_qty := public.convert_to_canonical_unit(v_item_id, v_input_qty, v_input_unit);

        -- Lookup BOM standard for this ingredient
        SELECT standard_qty INTO v_std_qty 
        FROM public.bom_items 
        WHERE bom_id = p_bom_id AND component_item_id = v_item_id;

        IF v_std_qty IS NULL THEN
            v_std_qty := v_canonical_qty;
        END IF;

        v_cons_var_pct := ROUND(((v_canonical_qty - v_std_qty) / v_std_qty) * 100.0, 2);
        v_is_cons_flagged := ABS(v_cons_var_pct) > v_bom.tolerance_percent;

        -- Record line item
        INSERT INTO public.production_run_items (
            production_run_id, item_id, item_role,
            standard_qty, actual_qty, good_qty, damaged_qty, unit,
            variance_percent, is_variance_flagged
        ) VALUES (
            v_run_id, v_item_id, 'RAW_MATERIAL',
            v_std_qty, v_canonical_qty, v_canonical_qty, 0, v_input_unit,
            v_cons_var_pct, v_is_cons_flagged
        );

        -- Deplete FIFO cost layers for this raw material with exact paise conservation
        v_needed_qty := v_canonical_qty;
        v_item_mat_cost_paisa := 0;

        FOR v_layer IN 
            SELECT * FROM public.inventory_cost_layers 
            WHERE item_id = v_item_id AND remaining_qty > 0 
            ORDER BY created_at ASC 
            FOR UPDATE
        LOOP
            IF v_needed_qty <= 0 THEN
                EXIT;
            END IF;

            v_consume_qty := LEAST(v_layer.remaining_qty, v_needed_qty);

            -- Exact proportional integer paise allocation
            IF v_consume_qty = v_layer.remaining_qty THEN
                v_layer_cost_paisa := v_layer.remaining_cost_paisa;
            ELSE
                v_layer_cost_paisa := ROUND((v_layer.remaining_cost_paisa::NUMERIC * v_consume_qty) / v_layer.remaining_qty);
            END IF;

            -- Deduct from layer
            UPDATE public.inventory_cost_layers 
            SET remaining_qty = remaining_qty - v_consume_qty,
                remaining_cost_paisa = remaining_cost_paisa - v_layer_cost_paisa
            WHERE id = v_layer.id;

            -- Record traceability allocation
            INSERT INTO public.production_run_cost_allocations (
                production_run_id, item_id, cost_layer_id,
                quantity_consumed, unit, unit_cost_paisa, allocated_cost_paisa
            ) VALUES (
                v_run_id, v_item_id, v_layer.id,
                v_consume_qty, v_layer.unit, v_layer.unit_cost_paisa, v_layer_cost_paisa
            );

            v_item_mat_cost_paisa := v_item_mat_cost_paisa + v_layer_cost_paisa;
            v_needed_qty := v_needed_qty - v_consume_qty;
        END LOOP;

        IF v_needed_qty > 0 THEN
            RAISE EXCEPTION 'Insufficient stock in FIFO layers for item %: needed % more', v_item_id, v_needed_qty;
        END IF;

        -- Record issue movement in stock ledger
        v_ledger_id := gen_random_uuid();
        INSERT INTO public.inventory_ledger (
            id, item_id, movement_type, quantity_delta, unit,
            unit_cost_paisa, total_cost_paisa,
            production_run_id, created_by, remarks
        ) VALUES (
            v_ledger_id, v_item_id, 'PRODUCTION_ISSUE', -v_canonical_qty, v_input_unit,
            ROUND(v_item_mat_cost_paisa / v_canonical_qty), v_item_mat_cost_paisa,
            v_run_id, v_caller_id, 'Raw material issued to run ' || v_run_no
        );

        v_total_material_cost_paisa := v_total_material_cost_paisa + v_item_mat_cost_paisa;
    END LOOP;

    -- 7. Process Packaging Materials
    -- 7A. Pouches: Deduct 194 total (188 good + 6 damaged) once
    SELECT id, canonical_unit INTO v_pouch_id, v_pouch_canonical_unit 
    FROM public.items WHERE code = 'PM-POUCH-200G';

    SELECT standard_qty INTO v_pouch_std_qty 
    FROM public.bom_items WHERE bom_id = p_bom_id AND component_item_id = v_pouch_id;
    IF v_pouch_std_qty IS NULL THEN v_pouch_std_qty := 200.0000; END IF;

    v_pouch_total_qty := p_output_qty + p_damaged_pouches; -- 194.0000
    v_pouch_var_pct := ROUND(((v_pouch_total_qty - v_pouch_std_qty) / v_pouch_std_qty) * 100.0, 2);

    INSERT INTO public.production_run_items (
        production_run_id, item_id, item_role,
        standard_qty, actual_qty, good_qty, damaged_qty, unit,
        variance_percent, is_variance_flagged
    ) VALUES (
        v_run_id, v_pouch_id, 'PACKAGING',
        v_pouch_std_qty, v_pouch_total_qty, p_output_qty, p_damaged_pouches, v_pouch_canonical_unit,
        v_pouch_var_pct, ABS(v_pouch_var_pct) > v_bom.tolerance_percent
    );

    -- Deplete Pouch FIFO layers
    v_needed_qty := v_pouch_total_qty;
    FOR v_layer IN 
        SELECT * FROM public.inventory_cost_layers 
        WHERE item_id = v_pouch_id AND remaining_qty > 0 
        ORDER BY created_at ASC 
        FOR UPDATE
    LOOP
        IF v_needed_qty <= 0 THEN EXIT; END IF;
        v_consume_qty := LEAST(v_layer.remaining_qty, v_needed_qty);

        IF v_consume_qty = v_layer.remaining_qty THEN
            v_layer_cost_paisa := v_layer.remaining_cost_paisa;
        ELSE
            v_layer_cost_paisa := ROUND((v_layer.remaining_cost_paisa::NUMERIC * v_consume_qty) / v_layer.remaining_qty);
        END IF;

        UPDATE public.inventory_cost_layers 
        SET remaining_qty = remaining_qty - v_consume_qty,
            remaining_cost_paisa = remaining_cost_paisa - v_layer_cost_paisa
        WHERE id = v_layer.id;

        INSERT INTO public.production_run_cost_allocations (
            production_run_id, item_id, cost_layer_id,
            quantity_consumed, unit, unit_cost_paisa, allocated_cost_paisa
        ) VALUES (
            v_run_id, v_pouch_id, v_layer.id,
            v_consume_qty, v_layer.unit, v_layer.unit_cost_paisa, v_layer_cost_paisa
        );

        v_pouch_cost_paisa := v_pouch_cost_paisa + v_layer_cost_paisa;
        v_needed_qty := v_needed_qty - v_consume_qty;
    END LOOP;

    IF v_needed_qty > 0 THEN
        RAISE EXCEPTION 'Insufficient pouch stock in FIFO layers: needed % more', v_needed_qty;
    END IF;

    -- Single inventory ledger deduction for pouches (194 total)
    v_ledger_id := gen_random_uuid();
    INSERT INTO public.inventory_ledger (
        id, item_id, movement_type, quantity_delta, unit,
        unit_cost_paisa, total_cost_paisa,
        production_run_id, created_by, remarks
    ) VALUES (
        v_ledger_id, v_pouch_id, 'PACKAGING_CONSUMPTION', -v_pouch_total_qty, v_pouch_canonical_unit,
        ROUND(v_pouch_cost_paisa / v_pouch_total_qty), v_pouch_cost_paisa,
        v_run_id, v_caller_id, 'Pouches consumed (188 good + 6 damaged) for ' || v_run_no
    );
    v_total_material_cost_paisa := v_total_material_cost_paisa + v_pouch_cost_paisa;

    -- 7B. Cartons: Deduct 9 cartons used
    SELECT id, canonical_unit INTO v_carton_id, v_carton_canonical_unit 
    FROM public.items WHERE code = 'PM-CARTON';

    SELECT standard_qty INTO v_carton_std_qty 
    FROM public.bom_items WHERE bom_id = p_bom_id AND component_item_id = v_carton_id;
    IF v_carton_std_qty IS NULL THEN v_carton_std_qty := 10.0000; END IF;

    v_carton_var_pct := ROUND(((p_cartons_used - v_carton_std_qty) / v_carton_std_qty) * 100.0, 2);

    INSERT INTO public.production_run_items (
        production_run_id, item_id, item_role,
        standard_qty, actual_qty, good_qty, damaged_qty, unit,
        variance_percent, is_variance_flagged
    ) VALUES (
        v_run_id, v_carton_id, 'PACKAGING',
        v_carton_std_qty, p_cartons_used, p_cartons_used, 0, v_carton_canonical_unit,
        v_carton_var_pct, ABS(v_carton_var_pct) > v_bom.tolerance_percent
    );

    -- Deplete Carton FIFO layers
    v_needed_qty := p_cartons_used;
    FOR v_layer IN 
        SELECT * FROM public.inventory_cost_layers 
        WHERE item_id = v_carton_id AND remaining_qty > 0 
        ORDER BY created_at ASC 
        FOR UPDATE
    LOOP
        IF v_needed_qty <= 0 THEN EXIT; END IF;
        v_consume_qty := LEAST(v_layer.remaining_qty, v_needed_qty);

        IF v_consume_qty = v_layer.remaining_qty THEN
            v_layer_cost_paisa := v_layer.remaining_cost_paisa;
        ELSE
            v_layer_cost_paisa := ROUND((v_layer.remaining_cost_paisa::NUMERIC * v_consume_qty) / v_layer.remaining_qty);
        END IF;

        UPDATE public.inventory_cost_layers 
        SET remaining_qty = remaining_qty - v_consume_qty,
            remaining_cost_paisa = remaining_cost_paisa - v_layer_cost_paisa
        WHERE id = v_layer.id;

        INSERT INTO public.production_run_cost_allocations (
            production_run_id, item_id, cost_layer_id,
            quantity_consumed, unit, unit_cost_paisa, allocated_cost_paisa
        ) VALUES (
            v_run_id, v_carton_id, v_layer.id,
            v_consume_qty, v_layer.unit, v_layer.unit_cost_paisa, v_layer_cost_paisa
        );

        v_carton_cost_paisa := v_carton_cost_paisa + v_layer_cost_paisa;
        v_needed_qty := v_needed_qty - v_consume_qty;
    END LOOP;

    IF v_needed_qty > 0 THEN
        RAISE EXCEPTION 'Insufficient carton stock in FIFO layers: needed % more', v_needed_qty;
    END IF;

    -- Inventory ledger deduction for cartons (9 pcs)
    v_ledger_id := gen_random_uuid();
    INSERT INTO public.inventory_ledger (
        id, item_id, movement_type, quantity_delta, unit,
        unit_cost_paisa, total_cost_paisa,
        production_run_id, created_by, remarks
    ) VALUES (
        v_ledger_id, v_carton_id, 'PACKAGING_CONSUMPTION', -p_cartons_used, v_carton_canonical_unit,
        ROUND(v_carton_cost_paisa / p_cartons_used), v_carton_cost_paisa,
        v_run_id, v_caller_id, 'Cartons used for ' || v_run_no
    );
    v_total_material_cost_paisa := v_total_material_cost_paisa + v_carton_cost_paisa;

    -- 8. Calculate Total Batch Cost & Unit Cost per Packet
    v_total_run_cost_paisa := v_total_material_cost_paisa + p_labour_cost_paisa + p_power_fuel_cost_paisa;
    v_cost_per_packet_paisa := ROUND(v_total_run_cost_paisa::NUMERIC / p_output_qty);

    -- 9. Add Finished Goods Stock to Ledger (+188 packets)
    v_fg_ledger_id := gen_random_uuid();
    INSERT INTO public.inventory_ledger (
        id, item_id, movement_type, quantity_delta, unit,
        unit_cost_paisa, total_cost_paisa,
        production_run_id, created_by, remarks
    ) VALUES (
        v_fg_ledger_id, v_bom.finished_good_id, 'PRODUCTION_YIELD', p_output_qty, v_bom.expected_output_unit,
        v_cost_per_packet_paisa, v_total_run_cost_paisa,
        v_run_id, v_caller_id, 'Finished goods produced from ' || v_run_no
    );

    -- 10. Create New Finished Goods FIFO Cost Layer with Exact Value Conservation
    INSERT INTO public.inventory_cost_layers (
        item_id, source_ledger_id, initial_qty, remaining_qty,
        unit, unit_cost_paisa, total_cost_paisa, remaining_cost_paisa, created_at
    ) VALUES (
        v_bom.finished_good_id, v_fg_ledger_id, p_output_qty, p_output_qty,
        v_bom.expected_output_unit, v_cost_per_packet_paisa,
        v_total_run_cost_paisa, v_total_run_cost_paisa, p_run_date::TIMESTAMPTZ
    );

    -- 11. Finalize Production Run Header
    UPDATE public.production_runs 
    SET material_cost_paisa = v_total_material_cost_paisa,
        total_run_cost_paisa = v_total_run_cost_paisa,
        cost_per_packet_paisa = v_cost_per_packet_paisa
    WHERE id = v_run_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'run_id', v_run_id,
        'run_no', v_run_no,
        'expected_output_qty', v_bom.expected_output_qty,
        'actual_output_qty', p_output_qty,
        'yield_variance_percent', v_yield_var_pct,
        'is_yield_flagged', v_is_yield_flagged,
        'material_cost_paisa', v_total_material_cost_paisa,
        'labour_cost_paisa', p_labour_cost_paisa,
        'power_fuel_cost_paisa', p_power_fuel_cost_paisa,
        'total_run_cost_paisa', v_total_run_cost_paisa,
        'cost_per_packet_paisa', v_cost_per_packet_paisa
    );
END;
$$;

-- 6. SALES ORDER SUBMISSION RPC (With Idempotency Protection)
CREATE OR REPLACE FUNCTION public.rpc_submit_sales_order(
    p_customer_id UUID,
    p_items JSONB, -- Array of {item_id, quantity, unit}
    p_idempotency_key UUID,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role app_role;
    v_existing RECORD;
    v_order_id UUID := gen_random_uuid();
    v_order_no VARCHAR(50);
    v_seq INT;
    v_customer RECORD;
    v_item JSONB;
    v_item_id UUID;
    v_item_record RECORD;
    v_input_qty NUMERIC(12,4);
    v_unit unit_type;
    v_canonical_qty NUMERIC(12,4);
    v_price_paisa BIGINT;
    v_subtotal_paisa BIGINT;
    v_total_taxable_paisa BIGINT := 0;
    v_cgst_paisa BIGINT := 0;
    v_sgst_paisa BIGINT := 0;
    v_igst_paisa BIGINT := 0;
    v_total_tax_paisa BIGINT := 0;
    v_grand_total_paisa BIGINT := 0;
    v_is_inter_state BOOLEAN;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role NOT IN ('salesman', 'admin') THEN
        RAISE EXCEPTION 'Access denied: Only salesmen or administrators can create orders. Caller role: %', v_caller_role;
    END IF;

    -- Idempotency Check: prevent duplicate submission on retries
    SELECT id, order_no, status, grand_total_paisa INTO v_existing
    FROM public.sales_orders 
    WHERE idempotency_key = p_idempotency_key;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'is_duplicate', TRUE,
            'order_id', v_existing.id,
            'order_no', v_existing.order_no,
            'status', v_existing.status,
            'grand_total_paisa', v_existing.grand_total_paisa,
            'message', 'Existing order returned for idempotency key.'
        );
    END IF;

    -- Validate Customer
    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer not found: %', p_customer_id;
    END IF;

    -- Intra-state (TN=33) vs Inter-state (e.g. KA=29)
    v_is_inter_state := (v_customer.state_code != '33');

    -- Generate Sequential Order Number
    SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.sales_orders;
    v_order_no := 'ORD-' || TO_CHAR(CURRENT_DATE, 'YYYY') || '-' || LPAD(v_seq::TEXT, 4, '0');

    -- Compute line items and subtotals
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_item_id := (v_item->>'item_id')::UUID;
        v_input_qty := (v_item->>'quantity')::NUMERIC;
        v_unit := (v_item->>'unit')::unit_type;

        SELECT * INTO v_item_record FROM public.items WHERE id = v_item_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Item not found: %', v_item_id;
        END IF;

        IF v_item_record.selling_price_paisa IS NULL OR v_item_record.selling_price_paisa <= 0 THEN
            RAISE EXCEPTION 'Item % does not have an active selling price.', v_item_record.code;
        END IF;

        v_canonical_qty := public.convert_to_canonical_unit(v_item_id, v_input_qty, v_unit);
        v_price_paisa := v_item_record.selling_price_paisa;
        v_subtotal_paisa := ROUND(v_canonical_qty * v_price_paisa);

        v_total_taxable_paisa := v_total_taxable_paisa + v_subtotal_paisa;
    END LOOP;

    -- Compute GST: 5% (Intra-state: 2.5% CGST + 2.5% SGST; Inter-state: 5% IGST)
    IF v_is_inter_state THEN
        v_igst_paisa := ROUND(v_total_taxable_paisa * 0.05);
        v_total_tax_paisa := v_igst_paisa;
    ELSE
        v_cgst_paisa := ROUND(v_total_taxable_paisa * 0.025);
        v_sgst_paisa := ROUND(v_total_taxable_paisa * 0.025);
        v_total_tax_paisa := v_cgst_paisa + v_sgst_paisa;
    END IF;

    v_grand_total_paisa := v_total_taxable_paisa + v_total_tax_paisa;

    -- Insert Sales Order Header
    INSERT INTO public.sales_orders (
        id, order_no, idempotency_key, customer_id, salesman_id,
        order_date, status, shortage_qty,
        total_taxable_paisa, total_tax_paisa, grand_total_paisa
    ) VALUES (
        v_order_id, v_order_no, p_idempotency_key, p_customer_id, v_caller_id,
        CURRENT_DATE, 'SUBMITTED', 0,
        v_total_taxable_paisa, v_total_tax_paisa, v_grand_total_paisa
    );

    -- Insert Line Items
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_item_id := (v_item->>'item_id')::UUID;
        v_input_qty := (v_item->>'quantity')::NUMERIC;
        v_unit := (v_item->>'unit')::unit_type;

        SELECT * INTO v_item_record FROM public.items WHERE id = v_item_id;
        v_canonical_qty := public.convert_to_canonical_unit(v_item_id, v_input_qty, v_unit);
        v_price_paisa := v_item_record.selling_price_paisa;
        v_subtotal_paisa := ROUND(v_canonical_qty * v_price_paisa);

        INSERT INTO public.sales_order_items (
            sales_order_id, item_id, quantity, unit, unit_price_paisa, subtotal_paisa
        ) VALUES (
            v_order_id, v_item_id, v_canonical_qty, v_item_record.canonical_unit, v_price_paisa, v_subtotal_paisa
        );
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'is_duplicate', FALSE,
        'order_id', v_order_id,
        'order_no', v_order_no,
        'status', 'SUBMITTED',
        'taxable_amount_paisa', v_total_taxable_paisa,
        'cgst_amount_paisa', v_cgst_paisa,
        'sgst_amount_paisa', v_sgst_paisa,
        'igst_amount_paisa', v_igst_paisa,
        'total_tax_paisa', v_total_tax_paisa,
        'grand_total_paisa', v_grand_total_paisa
    );
END;
$$;

-- 7. ORDER APPROVAL & INVOICING RPC (Concurrency Safe with Shortage Handling)
CREATE OR REPLACE FUNCTION public.rpc_approve_and_invoice_sales_order(
    p_order_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role app_role;
    v_order RECORD;
    v_customer RECORD;
    v_item RECORD;
    v_available_qty NUMERIC(12,4);
    v_has_shortage BOOLEAN := FALSE;
    v_shortage_qty NUMERIC(12,4) := 0;
    
    v_invoice_id UUID := gen_random_uuid();
    v_invoice_no VARCHAR(50);
    v_seq INT;
    v_is_inter_state BOOLEAN;
    
    v_cgst_rate NUMERIC(5,2) := 0;
    v_sgst_rate NUMERIC(5,2) := 0;
    v_igst_rate NUMERIC(5,2) := 0;
    v_cgst_paisa BIGINT := 0;
    v_sgst_paisa BIGINT := 0;
    v_igst_paisa BIGINT := 0;
    v_total_amount_paisa BIGINT := 0;
    
    v_line_cgst BIGINT := 0;
    v_line_sgst BIGINT := 0;
    v_line_igst BIGINT := 0;
    v_line_total BIGINT := 0;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role != 'admin' THEN
        RAISE EXCEPTION 'Access denied: Only administrators can approve orders and issue invoices. Caller role: %', v_caller_role;
    END IF;

    -- Fetch and lock order
    SELECT * INTO v_order FROM public.sales_orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found: %', p_order_id;
    END IF;

    IF v_order.status NOT IN ('SUBMITTED', 'PENDING_STOCK') THEN
        RAISE EXCEPTION 'Order cannot be approved from status %', v_order.status;
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = v_order.customer_id;
    v_is_inter_state := (v_customer.state_code != '33');

    -- Concurrency-safe Stock Availability Check with Row Locks
    FOR v_item IN 
        SELECT soi.item_id, soi.quantity, i.code AS item_code 
        FROM public.sales_order_items soi
        JOIN public.items i ON i.id = soi.item_id
        WHERE soi.sales_order_id = p_order_id
    LOOP
        -- Acquire row lock to serialize concurrent order approvals
        PERFORM id FROM public.items WHERE id = v_item.item_id FOR UPDATE;

        SELECT available_qty INTO v_available_qty 
        FROM public.view_available_stock 
        WHERE item_id = v_item.item_id;

        IF COALESCE(v_available_qty, 0) < v_item.quantity THEN
            v_has_shortage := TRUE;
            v_shortage_qty := v_item.quantity - COALESCE(v_available_qty, 0);
            EXIT;
        END IF;
    END LOOP;

    -- CASE 1: INSUFFICIENT STOCK
    -- Do not reserve stock. Do not issue invoice. Mark PENDING_STOCK and calculate tax preview.
    IF v_has_shortage THEN
        UPDATE public.sales_orders 
        SET status = 'PENDING_STOCK',
            shortage_qty = v_shortage_qty,
            reviewed_by = v_caller_id,
            reviewed_at = NOW()
        WHERE id = p_order_id;

        -- Tax preview calculation (unposted preview)
        IF v_is_inter_state THEN
            v_igst_paisa := ROUND(v_order.total_taxable_paisa * 0.05);
            v_total_amount_paisa := v_order.total_taxable_paisa + v_igst_paisa;
        ELSE
            v_cgst_paisa := ROUND(v_order.total_taxable_paisa * 0.025);
            v_sgst_paisa := ROUND(v_order.total_taxable_paisa * 0.025);
            v_total_amount_paisa := v_order.total_taxable_paisa + v_cgst_paisa + v_sgst_paisa;
        END IF;

        RETURN jsonb_build_object(
            'success', FALSE,
            'status', 'PENDING_STOCK',
            'shortage_qty', v_shortage_qty,
            'message', 'Insufficient stock to fulfill order. Marked as PENDING_STOCK. Zero stock reserved.',
            'tax_preview', jsonb_build_object(
                'is_inter_state', v_is_inter_state,
                'taxable_amount_paisa', v_order.total_taxable_paisa,
                'cgst_amount_paisa', v_cgst_paisa,
                'sgst_amount_paisa', v_sgst_paisa,
                'igst_amount_paisa', v_igst_paisa,
                'total_amount_paisa', v_total_amount_paisa
            )
        );
    END IF;

    -- CASE 2: SUFFICIENT STOCK
    -- Reserve stock atomically by advancing status to INVOICED and generate GST invoice
    SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.sales_invoices;
    v_invoice_no := 'INV/' || TO_CHAR(CURRENT_DATE, 'YYYY') || '-' || SUBSTRING((EXTRACT(YEAR FROM CURRENT_DATE) + 1)::TEXT FROM 3 FOR 2) || '/' || LPAD(v_seq::TEXT, 4, '0');

    IF v_is_inter_state THEN
        v_igst_rate := 5.00;
        v_igst_paisa := ROUND(v_order.total_taxable_paisa * 0.05);
        v_total_amount_paisa := v_order.total_taxable_paisa + v_igst_paisa;
    ELSE
        v_cgst_rate := 2.50;
        v_sgst_rate := 2.50;
        v_cgst_paisa := ROUND(v_order.total_taxable_paisa * 0.025);
        v_sgst_paisa := ROUND(v_order.total_taxable_paisa * 0.025);
        v_total_amount_paisa := v_order.total_taxable_paisa + v_cgst_paisa + v_sgst_paisa;
    END IF;

    -- Create Sales Invoice Header
    INSERT INTO public.sales_invoices (
        id, invoice_no, order_id, customer_id, invoice_date,
        place_of_supply_state_code, is_inter_state,
        taxable_amount_paisa,
        cgst_rate_percent, cgst_amount_paisa,
        sgst_rate_percent, sgst_amount_paisa,
        igst_rate_percent, igst_amount_paisa,
        total_amount_paisa, status, created_by
    ) VALUES (
        v_invoice_id, v_invoice_no, p_order_id, v_order.customer_id, CURRENT_DATE,
        v_customer.state_code, v_is_inter_state,
        v_order.total_taxable_paisa,
        v_cgst_rate, v_cgst_paisa,
        v_sgst_rate, v_sgst_paisa,
        v_igst_rate, v_igst_paisa,
        v_total_amount_paisa, 'POSTED', v_caller_id
    );

    -- Create Sales Invoice Line Items
    FOR v_item IN 
        SELECT soi.*, i.hsn_code 
        FROM public.sales_order_items soi
        JOIN public.items i ON i.id = soi.item_id
        WHERE soi.sales_order_id = p_order_id
    LOOP
        IF v_is_inter_state THEN
            v_line_igst := ROUND(v_item.subtotal_paisa * 0.05);
            v_line_total := v_item.subtotal_paisa + v_line_igst;
        ELSE
            v_line_cgst := ROUND(v_item.subtotal_paisa * 0.025);
            v_line_sgst := ROUND(v_item.subtotal_paisa * 0.025);
            v_line_total := v_item.subtotal_paisa + v_line_cgst + v_line_sgst;
        END IF;

        INSERT INTO public.sales_invoice_items (
            sales_invoice_id, item_id, hsn_code, quantity, unit,
            unit_price_paisa, taxable_amount_paisa,
            cgst_amount_paisa, sgst_amount_paisa, igst_amount_paisa,
            total_amount_paisa
        ) VALUES (
            v_invoice_id, v_item.item_id, v_item.hsn_code, v_item.quantity, v_item.unit,
            v_item.unit_price_paisa, v_item.subtotal_paisa,
            v_line_cgst, v_line_sgst, v_line_igst,
            v_line_total
        );
    END LOOP;

    -- Update Order Status to INVOICED (Stock remains reserved)
    UPDATE public.sales_orders 
    SET status = 'INVOICED',
        shortage_qty = 0,
        reviewed_by = v_caller_id,
        reviewed_at = NOW()
    WHERE id = p_order_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'status', 'INVOICED',
        'invoice_id', v_invoice_id,
        'invoice_no', v_invoice_no,
        'taxable_amount_paisa', v_order.total_taxable_paisa,
        'cgst_amount_paisa', v_cgst_paisa,
        'sgst_amount_paisa', v_sgst_paisa,
        'igst_amount_paisa', v_igst_paisa,
        'total_amount_paisa', v_total_amount_paisa,
        'message', 'Order approved, stock reserved, and GST invoice generated.'
    );
END;
$$;

-- Keep rpc_approve_sales_order functioning by delegating to rpc_approve_and_invoice_sales_order
CREATE OR REPLACE FUNCTION public.rpc_approve_sales_order(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    RETURN public.rpc_approve_and_invoice_sales_order(p_order_id);
END;
$$;

-- 8. ATOMIC DISPATCH RPC WITH EXACT FIFO COST CONSERVATION
CREATE OR REPLACE FUNCTION public.rpc_dispatch_sales_invoice(
    p_invoice_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role app_role;
    v_invoice RECORD;
    v_line RECORD;
    v_needed_qty NUMERIC(12,4);
    v_layer RECORD;
    v_consume_qty NUMERIC(12,4);
    v_alloc_paisa BIGINT;
    v_item_cogs_paisa BIGINT;
    v_total_invoice_cogs_paisa BIGINT := 0;
    v_ledger_id UUID;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role NOT IN ('admin', 'production') THEN
        RAISE EXCEPTION 'Access denied: Only administrators or production supervisors can dispatch orders. Caller role: %', v_caller_role;
    END IF;

    -- Fetch and lock invoice
    SELECT * INTO v_invoice FROM public.sales_invoices WHERE id = p_invoice_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sales invoice not found: %', p_invoice_id;
    END IF;

    IF v_invoice.status != 'POSTED' THEN
        RAISE EXCEPTION 'Invoice cannot be dispatched because status is %', v_invoice.status;
    END IF;

    IF v_invoice.dispatched_at IS NOT NULL THEN
        RAISE EXCEPTION 'Invoice % has already been dispatched at %', v_invoice.invoice_no, v_invoice.dispatched_at;
    END IF;

    -- Process Each Dispatched Line Item
    FOR v_line IN 
        SELECT * FROM public.sales_invoice_items 
        WHERE sales_invoice_id = p_invoice_id
    LOOP
        v_needed_qty := v_line.quantity;
        v_item_cogs_paisa := 0;

        -- Deplete FIFO Cost Layers with exact integer paise conservation
        FOR v_layer IN 
            SELECT * FROM public.inventory_cost_layers 
            WHERE item_id = v_line.item_id AND remaining_qty > 0 
            ORDER BY created_at ASC 
            FOR UPDATE
        LOOP
            IF v_needed_qty <= 0 THEN
                EXIT;
            END IF;

            v_consume_qty := LEAST(v_layer.remaining_qty, v_needed_qty);

            -- Exact proportional integer paise allocation
            IF v_consume_qty = v_layer.remaining_qty THEN
                v_alloc_paisa := v_layer.remaining_cost_paisa;
            ELSE
                v_alloc_paisa := ROUND((v_layer.remaining_cost_paisa::NUMERIC * v_consume_qty) / v_layer.remaining_qty);
            END IF;

            -- Deduct from layer
            UPDATE public.inventory_cost_layers 
            SET remaining_qty = remaining_qty - v_consume_qty,
                remaining_cost_paisa = remaining_cost_paisa - v_alloc_paisa
            WHERE id = v_layer.id;

            -- Record traceability cost allocation
            INSERT INTO public.sales_invoice_cost_allocations (
                sales_invoice_id, item_id, cost_layer_id,
                quantity_consumed, unit, allocated_cost_paisa
            ) VALUES (
                p_invoice_id, v_line.item_id, v_layer.id,
                v_consume_qty, v_layer.unit, v_alloc_paisa
            );

            v_item_cogs_paisa := v_item_cogs_paisa + v_alloc_paisa;
            v_needed_qty := v_needed_qty - v_consume_qty;
        END LOOP;

        IF v_needed_qty > 0 THEN
            RAISE EXCEPTION 'Insufficient stock in FIFO layers to dispatch item %: needed % more', v_line.item_id, v_needed_qty;
        END IF;

        -- Record outward movement in immutable inventory_ledger
        v_ledger_id := gen_random_uuid();
        INSERT INTO public.inventory_ledger (
            id, item_id, movement_type, quantity_delta, unit,
            unit_cost_paisa, total_cost_paisa,
            sales_invoice_id, created_by, remarks
        ) VALUES (
            v_ledger_id, v_line.item_id, 'DISPATCH_OUTWARD', -v_line.quantity, v_line.unit,
            ROUND(v_item_cogs_paisa / v_line.quantity), v_item_cogs_paisa,
            p_invoice_id, v_caller_id, 'Dispatched goods for invoice ' || v_invoice.invoice_no
        );

        v_total_invoice_cogs_paisa := v_total_invoice_cogs_paisa + v_item_cogs_paisa;
    END LOOP;

    -- Update Invoice Dispatched Timestamp
    UPDATE public.sales_invoices 
    SET dispatched_at = NOW() 
    WHERE id = p_invoice_id;

    -- Advance Order Status to DISPATCHED (Releases reservation atomically with ledger deduction)
    UPDATE public.sales_orders 
    SET status = 'DISPATCHED' 
    WHERE id = v_invoice.order_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'invoice_id', p_invoice_id,
        'invoice_no', v_invoice.invoice_no,
        'dispatched_at', NOW(),
        'total_cogs_paisa', v_total_invoice_cogs_paisa,
        'message', 'Goods dispatched atomically. On-hand stock reduced and reservation released.'
    );
END;
$$;

-- 9. CUSTOMER PAYMENT RECORDING RPC
CREATE OR REPLACE FUNCTION public.rpc_record_customer_payment(
    p_customer_id UUID,
    p_invoice_id UUID DEFAULT NULL,
    p_amount_paisa BIGINT DEFAULT 0,
    p_payment_mode payment_mode DEFAULT 'NEFT',
    p_reference_no VARCHAR DEFAULT NULL,
    p_payment_date DATE DEFAULT CURRENT_DATE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role app_role;
    v_payment_id UUID := gen_random_uuid();
    v_customer RECORD;
    v_invoice RECORD;
    v_total_billed BIGINT;
    v_total_paid BIGINT;
    v_outstanding BIGINT;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role != 'admin' THEN
        RAISE EXCEPTION 'Access denied: Only administrators can record customer payments. Caller role: %', v_caller_role;
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer not found: %', p_customer_id;
    END IF;

    IF p_invoice_id IS NOT NULL THEN
        SELECT * INTO v_invoice FROM public.sales_invoices WHERE id = p_invoice_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Invoice not found: %', p_invoice_id;
        END IF;
        IF v_invoice.customer_id != p_customer_id THEN
            RAISE EXCEPTION 'Invoice % does not belong to customer %', p_invoice_id, p_customer_id;
        END IF;
    END IF;

    IF p_amount_paisa <= 0 THEN
        RAISE EXCEPTION 'Payment amount must be greater than zero. Received: %', p_amount_paisa;
    END IF;

    -- Record Payment
    INSERT INTO public.sales_payments (
        id, customer_id, invoice_id, payment_date,
        amount_paisa, payment_mode, reference_no, created_by
    ) VALUES (
        v_payment_id, p_customer_id, p_invoice_id, p_payment_date,
        p_amount_paisa, p_payment_mode, p_reference_no, v_caller_id
    );

    -- Calculate Updated Customer Outstanding Balance
    SELECT COALESCE(SUM(total_amount_paisa), 0) INTO v_total_billed
    FROM public.sales_invoices 
    WHERE customer_id = p_customer_id AND status = 'POSTED';

    SELECT COALESCE(SUM(amount_paisa), 0) INTO v_total_paid
    FROM public.sales_payments 
    WHERE customer_id = p_customer_id;

    v_outstanding := v_total_billed - v_total_paid;

    RETURN jsonb_build_object(
        'success', TRUE,
        'payment_id', v_payment_id,
        'customer_id', p_customer_id,
        'amount_paid_paisa', p_amount_paisa,
        'total_billed_paisa', v_total_billed,
        'total_paid_paisa', v_total_paid,
        'outstanding_balance_paisa', v_outstanding
    );
END;
$$;

-- 10. INVOICE CANCELLATION / CREDIT NOTE RPC
-- Separates accounting cancellation from physical stock restoration
CREATE OR REPLACE FUNCTION public.rpc_cancel_sales_invoice(
    p_invoice_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role app_role;
    v_invoice RECORD;
    v_was_dispatched BOOLEAN;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role != 'admin' THEN
        RAISE EXCEPTION 'Access denied: Only administrators can cancel invoices. Caller role: %', v_caller_role;
    END IF;

    SELECT * INTO v_invoice FROM public.sales_invoices WHERE id = p_invoice_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invoice not found: %', p_invoice_id;
    END IF;

    IF v_invoice.status = 'CANCELLED' THEN
        RAISE EXCEPTION 'Invoice % is already cancelled.', v_invoice.invoice_no;
    END IF;

    v_was_dispatched := (v_invoice.dispatched_at IS NOT NULL);

    -- Cancel the invoice
    UPDATE public.sales_invoices 
    SET status = 'CANCELLED',
        cancellation_reason = p_reason,
        cancelled_by = v_caller_id,
        cancelled_at = NOW()
    WHERE id = p_invoice_id;

    -- Audit Log
    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'sales_invoices', p_invoice_id, 'CANCEL',
        jsonb_build_object('status', 'POSTED'),
        jsonb_build_object('status', 'CANCELLED', 'reason', p_reason, 'was_dispatched', v_was_dispatched),
        v_caller_id
    );

    IF NOT v_was_dispatched THEN
        -- If goods were NOT dispatched, cancel the sales order to release reservation
        UPDATE public.sales_orders 
        SET status = 'CANCELLED' 
        WHERE id = v_invoice.order_id;

        RETURN jsonb_build_object(
            'success', TRUE,
            'invoice_id', p_invoice_id,
            'invoice_no', v_invoice.invoice_no,
            'status', 'CANCELLED',
            'stock_restored', FALSE,
            'message', 'Invoice cancelled prior to dispatch. Reservation released; stock ledger untouched.'
        );
    ELSE
        -- If goods WERE dispatched, credit note reverses accounting/tax ONLY. Stock is NOT restored without physical return receipt!
        RETURN jsonb_build_object(
            'success', TRUE,
            'invoice_id', p_invoice_id,
            'invoice_no', v_invoice.invoice_no,
            'status', 'CANCELLED',
            'stock_restored', FALSE,
            'message', 'Credit note issued. Accounting reversed. Physical stock NOT restored into inventory without a Goods Return Receipt.'
        );
    END IF;
END;
$$;

-- 11. PHYSICAL GOODS RETURN RECEIPT RPC
-- Physical return receipt that inspects and restores physical stock into inventory
CREATE OR REPLACE FUNCTION public.rpc_receive_sales_return(
    p_invoice_id UUID,
    p_condition VARCHAR,
    p_remarks TEXT,
    p_items JSONB -- Array of {item_id, quantity, unit}
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role app_role;
    v_invoice RECORD;
    v_receipt_id UUID := gen_random_uuid();
    v_receipt_no VARCHAR(50);
    v_seq INT;
    v_item JSONB;
    v_item_id UUID;
    v_input_qty NUMERIC(12,4);
    v_unit unit_type;
    v_canonical_qty NUMERIC(12,4);
    v_item_record RECORD;
    v_ledger_id UUID;
    v_cost_layer_id UUID;
    v_est_unit_cost BIGINT := 0;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role NOT IN ('admin', 'production') THEN
        RAISE EXCEPTION 'Access denied: Only administrators or production supervisors can inspect and receive returns. Caller role: %', v_caller_role;
    END IF;

    SELECT * INTO v_invoice FROM public.sales_invoices WHERE id = p_invoice_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invoice not found: %', p_invoice_id;
    END IF;

    IF v_invoice.dispatched_at IS NULL THEN
        RAISE EXCEPTION 'Cannot record physical return for invoice % because it was never dispatched.', v_invoice.invoice_no;
    END IF;

    -- Generate Sequential Receipt Number
    SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.goods_return_receipts;
    v_receipt_no := 'RET-' || TO_CHAR(CURRENT_DATE, 'YYYY') || '-' || LPAD(v_seq::TEXT, 4, '0');

    -- Insert Goods Return Receipt Header
    INSERT INTO public.goods_return_receipts (
        id, receipt_no, invoice_id, return_date,
        inspected_by, condition, remarks
    ) VALUES (
        v_receipt_id, v_receipt_no, p_invoice_id, CURRENT_DATE,
        v_caller_id, p_condition, p_remarks
    );

    -- Only restore to inventory if condition is RESALABLE or INSPECTED_GOOD
    IF p_condition IN ('RESALABLE', 'INSPECTED_GOOD', 'GOOD') THEN
        FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
        LOOP
            v_item_id := (v_item->>'item_id')::UUID;
            v_input_qty := (v_item->>'quantity')::NUMERIC;
            v_unit := (v_item->>'unit')::unit_type;

            SELECT * INTO v_item_record FROM public.items WHERE id = v_item_id;
            v_canonical_qty := public.convert_to_canonical_unit(v_item_id, v_input_qty, v_unit);

            -- Estimate unit cost from previous dispatch allocation or production
            SELECT COALESCE(ROUND(SUM(allocated_cost_paisa) / SUM(quantity_consumed)), 0) INTO v_est_unit_cost
            FROM public.sales_invoice_cost_allocations 
            WHERE sales_invoice_id = p_invoice_id AND item_id = v_item_id;

            -- Inward movement in inventory_ledger
            v_ledger_id := gen_random_uuid();
            INSERT INTO public.inventory_ledger (
                id, item_id, movement_type, quantity_delta, unit,
                unit_cost_paisa, total_cost_paisa,
                goods_return_receipt_id, created_by, remarks
            ) VALUES (
                v_ledger_id, v_item_id, 'SALES_RETURN_RECEIPT', v_canonical_qty, v_item_record.canonical_unit,
                v_est_unit_cost, ROUND(v_canonical_qty * v_est_unit_cost),
                v_receipt_id, v_caller_id, 'Restocked from return receipt ' || v_receipt_no
            );

            -- Create New FIFO Cost Layer for Returned Stock
            v_cost_layer_id := gen_random_uuid();
            INSERT INTO public.inventory_cost_layers (
                id, item_id, source_ledger_id, initial_qty, remaining_qty,
                unit, unit_cost_paisa, total_cost_paisa, remaining_cost_paisa, created_at
            ) VALUES (
                v_cost_layer_id, v_item_id, v_ledger_id, v_canonical_qty, v_canonical_qty,
                v_item_record.canonical_unit, v_est_unit_cost,
                ROUND(v_canonical_qty * v_est_unit_cost), ROUND(v_canonical_qty * v_est_unit_cost),
                NOW()
            );
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'return_receipt_id', v_receipt_id,
        'receipt_no', v_receipt_no,
        'condition', p_condition,
        'stock_restored', (p_condition IN ('RESALABLE', 'INSPECTED_GOOD', 'GOOD')),
        'message', 'Physical return receipt logged.'
    );
END;
$$;

-- 12. RECEIVABLES & AGING VIEW
CREATE OR REPLACE VIEW public.view_customer_receivables AS
SELECT 
    c.id AS customer_id,
    c.name AS customer_name,
    c.customer_type,
    c.state_code,
    COALESCE(inv.total_billed_paisa, 0) AS total_billed_paisa,
    COALESCE(pay.total_paid_paisa, 0) AS total_paid_paisa,
    (COALESCE(inv.total_billed_paisa, 0) - COALESCE(pay.total_paid_paisa, 0)) AS outstanding_balance_paisa
FROM public.customers c
LEFT JOIN (
    SELECT 
        customer_id,
        SUM(total_amount_paisa) AS total_billed_paisa
    FROM public.sales_invoices
    WHERE status = 'POSTED'
    GROUP BY customer_id
) inv ON inv.customer_id = c.id
LEFT JOIN (
    SELECT 
        customer_id,
        SUM(amount_paisa) AS total_paid_paisa
    FROM public.sales_payments
    GROUP BY customer_id
) pay ON pay.customer_id = c.id;

-- 13. REVOKE & GRANT PERMISSIONS ON NEW RPCS
REVOKE ALL ON FUNCTION public.rpc_submit_sales_order(UUID, JSONB, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_submit_sales_order(UUID, JSONB, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_approve_and_invoice_sales_order(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_approve_and_invoice_sales_order(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_dispatch_sales_invoice(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_dispatch_sales_invoice(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_record_customer_payment(UUID, UUID, BIGINT, payment_mode, VARCHAR, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_record_customer_payment(UUID, UUID, BIGINT, payment_mode, VARCHAR, DATE) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_cancel_sales_invoice(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_sales_invoice(UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rpc_receive_sales_return(UUID, VARCHAR, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_receive_sales_return(UUID, VARCHAR, TEXT, JSONB) TO authenticated, service_role;
