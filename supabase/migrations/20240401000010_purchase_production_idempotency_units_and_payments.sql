-- ======================================================================
-- Migration: 20240401000010_purchase_production_idempotency_units_and_payments.sql
-- Description: 
--   1. Idempotency protection for purchase invoices and production runs.
--   2. Strict material category checks (no finished goods in purchase intake).
--   3. Configurable reorder levels in stock summary view and management RPC.
--   4. Conditional payment methods (Cash, UPI, NEFT, Cheque with bank/clearing fields).
--   5. Condition-aware sales return receipts (Resalable restocks; Damaged/Scrap does not).
-- ======================================================================

-- 1. Schema Alterations
ALTER TABLE public.purchase_invoices 
    ADD COLUMN IF NOT EXISTS idempotency_key UUID UNIQUE;

ALTER TABLE public.production_runs 
    ADD COLUMN IF NOT EXISTS idempotency_key UUID UNIQUE;

ALTER TABLE public.sales_payments 
    ADD COLUMN IF NOT EXISTS bank_name VARCHAR(100),
    ADD COLUMN IF NOT EXISTS cheque_no VARCHAR(50),
    ADD COLUMN IF NOT EXISTS cheque_date DATE,
    ADD COLUMN IF NOT EXISTS clearing_status VARCHAR(20) DEFAULT 'CLEARED';

-- 2. Update view_stock_balances to expose reorder_level
CREATE OR REPLACE VIEW public.view_stock_balances AS
SELECT 
    i.id AS item_id,
    i.code AS item_code,
    i.name AS item_name,
    i.category,
    i.canonical_unit,
    COALESCE(SUM(l.quantity_delta), 0) AS on_hand_qty,
    COALESCE(layer_val.total_valuation_paisa, 0) AS total_valuation_paisa,
    i.reorder_level
FROM public.items i
LEFT JOIN public.inventory_ledger l ON l.item_id = i.id
LEFT JOIN (
    SELECT item_id, SUM(remaining_cost_paisa) AS total_valuation_paisa
    FROM public.inventory_cost_layers
    WHERE remaining_qty > 0
    GROUP BY item_id
) layer_val ON layer_val.item_id = i.id
GROUP BY i.id, i.code, i.name, i.category, i.canonical_unit, i.reorder_level, layer_val.total_valuation_paisa;

-- Update view_stock_summary to include reorder_level
CREATE OR REPLACE VIEW public.view_stock_summary AS
SELECT 
    b.item_id,
    b.item_code,
    b.item_name,
    b.category,
    b.canonical_unit,
    b.on_hand_qty,
    COALESCE(r.reserved_qty, 0) AS reserved_qty,
    (b.on_hand_qty - COALESCE(r.reserved_qty, 0)) AS available_qty,
    b.total_valuation_paisa,
    CASE 
        WHEN b.on_hand_qty > 0 THEN ROUND(b.total_valuation_paisa / b.on_hand_qty)
        ELSE 0 
    END AS effective_unit_cost_paisa,
    b.reorder_level
FROM public.view_stock_balances b
LEFT JOIN (
    SELECT soi.item_id, SUM(soi.quantity) AS reserved_qty
    FROM public.sales_order_items soi
    JOIN public.sales_orders so ON so.id = soi.sales_order_id
    WHERE so.status IN ('APPROVED', 'INVOICED')
    GROUP BY soi.item_id
) r ON r.item_id = b.item_id;

GRANT SELECT ON public.view_stock_balances TO authenticated;
GRANT SELECT ON public.view_stock_summary TO authenticated;

-- Helper RPC to configure reorder level per item
CREATE OR REPLACE FUNCTION public.rpc_set_item_reorder_level(
    p_item_code VARCHAR,
    p_reorder_level NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role app_role;
    v_item RECORD;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role NOT IN ('admin', 'owner') THEN
        RAISE EXCEPTION 'Access denied: Only administrators or owners can configure reorder thresholds.';
    END IF;

    SELECT * INTO v_item FROM public.items WHERE code = p_item_code FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Item not found: %', p_item_code;
    END IF;

    UPDATE public.items 
    SET reorder_level = GREATEST(0, p_reorder_level)
    WHERE id = v_item.id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'item_code', p_item_code,
        'new_reorder_level', GREATEST(0, p_reorder_level)
    );
END;
$$;
GRANT EXECUTE ON FUNCTION public.rpc_set_item_reorder_level(VARCHAR, NUMERIC) TO authenticated, service_role;


-- 3. rpc_record_purchase with Idempotency & Finished Goods Guard
DROP FUNCTION IF EXISTS public.rpc_record_purchase(UUID, VARCHAR, DATE, JSONB);
DROP FUNCTION IF EXISTS public.rpc_record_purchase(UUID, VARCHAR, DATE, JSONB, UUID);

CREATE OR REPLACE FUNCTION public.rpc_record_purchase(
    p_vendor_id UUID,
    p_vendor_invoice_no VARCHAR,
    p_invoice_date DATE,
    p_items JSONB,
    p_idempotency_key UUID DEFAULT NULL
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
    v_invoice_id UUID := gen_random_uuid();
    v_item JSONB;
    v_item_id UUID;
    v_item_code VARCHAR;
    v_category item_category;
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
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role NOT IN ('admin', 'production') THEN
        RAISE EXCEPTION 'Access denied: Only administrators and production supervisors can record purchases. Caller role: %', v_caller_role;
    END IF;

    -- Idempotency check 1: By client idempotency key
    IF p_idempotency_key IS NOT NULL THEN
        SELECT * INTO v_existing FROM public.purchase_invoices WHERE idempotency_key = p_idempotency_key;
        IF FOUND THEN
            RETURN jsonb_build_object(
                'success', TRUE,
                'is_duplicate', TRUE,
                'purchase_invoice_id', v_existing.id,
                'vendor_invoice_no', v_existing.vendor_invoice_no,
                'taxable_amount_paisa', v_existing.taxable_amount_paisa,
                'gst_amount_paisa', v_existing.gst_amount_paisa,
                'total_amount_paisa', v_existing.total_amount_paisa,
                'message', 'Purchase invoice already recorded (idempotent replay).'
            );
        END IF;
    END IF;

    -- Idempotency check 2: By unique (vendor_id, vendor_invoice_no)
    SELECT * INTO v_existing FROM public.purchase_invoices 
    WHERE vendor_id = p_vendor_id AND LOWER(TRIM(vendor_invoice_no)) = LOWER(TRIM(p_vendor_invoice_no));
    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'is_duplicate', TRUE,
            'purchase_invoice_id', v_existing.id,
            'vendor_invoice_no', v_existing.vendor_invoice_no,
            'taxable_amount_paisa', v_existing.taxable_amount_paisa,
            'gst_amount_paisa', v_existing.gst_amount_paisa,
            'total_amount_paisa', v_existing.total_amount_paisa,
            'message', 'Purchase invoice already exists for this vendor and invoice number (duplicate submission ignored).'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.vendors WHERE id = p_vendor_id) THEN
        RAISE EXCEPTION 'Vendor does not exist: %', p_vendor_id;
    END IF;

    -- Validate Line Items before inserting header
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_item_id := (v_item->>'item_id')::UUID;
        SELECT code, category INTO v_item_code, v_category FROM public.items WHERE id = v_item_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Item not found in master database: %', v_item_id;
        END IF;

        -- Strict Rule: Do not allow finished goods in purchase intake
        IF v_category = 'FINISHED_GOOD' THEN
            RAISE EXCEPTION 'Cannot purchase finished good % (%) through raw-material purchase intake. Finished goods must be generated through production runs.', 
                v_item_code, v_item_id;
        END IF;
    END LOOP;

    -- Create Purchase Invoice Header
    INSERT INTO public.purchase_invoices (
        id, vendor_id, vendor_invoice_no, invoice_date,
        taxable_amount_paisa, gst_amount_paisa, total_amount_paisa,
        status, created_by, idempotency_key
    ) VALUES (
        v_invoice_id, p_vendor_id, TRIM(p_vendor_invoice_no), p_invoice_date,
        0, 0, 0, 'POSTED', v_caller_id, p_idempotency_key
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

        -- If input unit is canonical, rate is per canonical unit
        -- Total taxable = canonical_qty * rate_paisa (or input_qty * rate_paisa if input unit equals canonical)
        v_taxable_paisa := ROUND(v_canonical_qty * v_rate_paisa);
        v_gst_paisa := ROUND(v_taxable_paisa * (v_gst_rate / 100.0));
        v_line_total_paisa := v_taxable_paisa + v_gst_paisa;

        v_total_taxable_paisa := v_total_taxable_paisa + v_taxable_paisa;
        v_total_gst_paisa := v_total_gst_paisa + v_gst_paisa;
        v_grand_total_paisa := v_grand_total_paisa + v_line_total_paisa;

        INSERT INTO public.purchase_invoice_items (
            purchase_invoice_id, item_id, quantity, unit,
            rate_paisa, taxable_amount_paisa, gst_rate_percent,
            gst_amount_paisa, total_amount_paisa
        ) VALUES (
            v_invoice_id, v_item_id, v_canonical_qty, v_canonical_unit,
            v_rate_paisa, v_taxable_paisa, v_gst_rate,
            v_gst_paisa, v_line_total_paisa
        );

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

        INSERT INTO public.inventory_cost_layers (
            item_id, source_ledger_id, initial_qty, remaining_qty,
            unit, unit_cost_paisa, total_cost_paisa, remaining_cost_paisa, created_at
        ) VALUES (
            v_item_id, v_ledger_id, v_canonical_qty, v_canonical_qty,
            v_canonical_unit, v_rate_paisa, v_taxable_paisa, v_taxable_paisa, p_invoice_date::TIMESTAMPTZ
        );
    END LOOP;

    UPDATE public.purchase_invoices 
    SET taxable_amount_paisa = v_total_taxable_paisa,
        gst_amount_paisa = v_total_gst_paisa,
        total_amount_paisa = v_grand_total_paisa
    WHERE id = v_invoice_id;

    -- Transactional Audit Log
    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'purchase_invoices', v_invoice_id, 'PURCHASE_POST',
        NULL,
        jsonb_build_object(
            'vendor_id', p_vendor_id,
            'vendor_invoice_no', p_vendor_invoice_no,
            'taxable_amount_paisa', v_total_taxable_paisa,
            'gst_amount_paisa', v_total_gst_paisa,
            'total_amount_paisa', v_grand_total_paisa,
            'items_count', jsonb_array_length(p_items)
        ),
        v_caller_id
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'is_duplicate', FALSE,
        'purchase_invoice_id', v_invoice_id,
        'vendor_invoice_no', p_vendor_invoice_no,
        'taxable_amount_paisa', v_total_taxable_paisa,
        'gst_amount_paisa', v_total_gst_paisa,
        'total_amount_paisa', v_grand_total_paisa,
        'message', 'Purchase invoice recorded and FIFO cost layers provisioned.'
    );
END;
$$;
GRANT EXECUTE ON FUNCTION public.rpc_record_purchase(UUID, VARCHAR, DATE, JSONB, UUID) TO authenticated, service_role;


-- 4. rpc_post_production_run with Idempotency Protection
DROP FUNCTION IF EXISTS public.rpc_post_production_run(UUID, DATE, JSONB, NUMERIC, NUMERIC, NUMERIC, BIGINT, BIGINT);
DROP FUNCTION IF EXISTS public.rpc_post_production_run(UUID, DATE, JSONB, NUMERIC, NUMERIC, NUMERIC, BIGINT, BIGINT, UUID);

CREATE OR REPLACE FUNCTION public.rpc_post_production_run(
    p_bom_id UUID,
    p_run_date DATE,
    p_inputs JSONB, -- Array of {item_id, actual_qty, unit}
    p_output_qty NUMERIC,
    p_damaged_pouches NUMERIC,
    p_cartons_used NUMERIC,
    p_labour_cost_paisa BIGINT,
    p_power_fuel_cost_paisa BIGINT,
    p_idempotency_key UUID DEFAULT NULL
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

    -- Idempotency check: By client idempotency key
    IF p_idempotency_key IS NOT NULL THEN
        SELECT * INTO v_existing FROM public.production_runs WHERE idempotency_key = p_idempotency_key;
        IF FOUND THEN
            RETURN jsonb_build_object(
                'success', TRUE,
                'is_duplicate', TRUE,
                'run_id', v_existing.id,
                'run_no', v_existing.run_no,
                'actual_output_qty', v_existing.actual_output_qty,
                'total_run_cost_paisa', v_existing.total_run_cost_paisa,
                'cost_per_packet_paisa', v_existing.cost_per_packet_paisa,
                'yield_variance_percent', v_existing.yield_variance_percent,
                'is_yield_flagged', v_existing.is_yield_flagged,
                'message', 'Production run already posted (idempotent replay).'
            );
        END IF;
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
        status, idempotency_key, created_by
    ) VALUES (
        v_run_id, v_run_no, p_bom_id, p_run_date,
        v_bom.expected_output_qty, p_output_qty,
        v_yield_var_pct, v_is_yield_flagged,
        p_labour_cost_paisa, p_power_fuel_cost_paisa,
        0, 0, 0, 'COMPLETED', p_idempotency_key, v_caller_id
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
        'is_duplicate', FALSE,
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
GRANT EXECUTE ON FUNCTION public.rpc_post_production_run(UUID, DATE, JSONB, NUMERIC, NUMERIC, NUMERIC, BIGINT, BIGINT, UUID) TO authenticated, service_role;


-- 5. rpc_record_customer_payment Supporting Conditional Payment Methods
DROP FUNCTION IF EXISTS public.rpc_record_customer_payment(UUID, UUID, BIGINT, payment_mode, VARCHAR, DATE);
DROP FUNCTION IF EXISTS public.rpc_record_customer_payment(UUID, UUID, BIGINT, payment_mode, VARCHAR, DATE, VARCHAR, VARCHAR, DATE, VARCHAR);

CREATE OR REPLACE FUNCTION public.rpc_record_customer_payment(
    p_customer_id UUID,
    p_invoice_id UUID DEFAULT NULL,
    p_amount_paisa BIGINT DEFAULT 0,
    p_payment_mode payment_mode DEFAULT 'NEFT',
    p_reference_no VARCHAR DEFAULT NULL,
    p_payment_date DATE DEFAULT CURRENT_DATE,
    p_bank_name VARCHAR DEFAULT NULL,
    p_cheque_no VARCHAR DEFAULT NULL,
    p_cheque_date DATE DEFAULT NULL,
    p_clearing_status VARCHAR DEFAULT 'CLEARED'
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
    v_order RECORD;
    v_ref VARCHAR(100);
    v_total_invoiced BIGINT;
    v_total_credited BIGINT;
    v_net_billed BIGINT;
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

    IF p_invoice_id IS NULL THEN
        RAISE EXCEPTION 'Payment recording is limited to valid posted invoices. Standalone or uninvoiced payments are not permitted.';
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer not found: %', p_customer_id;
    END IF;

    SELECT * INTO v_invoice FROM public.sales_invoices WHERE id = p_invoice_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invoice not found: %', p_invoice_id;
    END IF;

    IF v_invoice.status != 'POSTED' THEN
        RAISE EXCEPTION 'Payment can only be recorded against POSTED invoices. Current invoice % status is %.', 
            v_invoice.invoice_no, v_invoice.status;
    END IF;

    IF v_invoice.customer_id != p_customer_id THEN
        RAISE EXCEPTION 'Invoice % does not belong to customer %', p_invoice_id, p_customer_id;
    END IF;

    SELECT * INTO v_order FROM public.sales_orders WHERE id = v_invoice.order_id;
    IF v_order.status = 'PENDING_STOCK' OR v_order.shortage_qty > 0 THEN
        RAISE EXCEPTION 'Cannot record payment: linked order % is in PENDING_STOCK status.', v_order.order_no;
    END IF;

    IF p_amount_paisa <= 0 THEN
        RAISE EXCEPTION 'Payment amount must be greater than zero. Received: %', p_amount_paisa;
    END IF;

    -- Conditional Reference Handling
    IF p_payment_mode = 'CASH' THEN
        v_ref := COALESCE(NULLIF(TRIM(p_reference_no), ''), 'CASH-REC-' || TO_CHAR(NOW(), 'YYYYMMDD-HH24MISS'));
    ELSIF p_payment_mode = 'CHEQUE' THEN
        IF p_cheque_no IS NULL OR TRIM(p_cheque_no) = '' THEN
            RAISE EXCEPTION 'Cheque number is required for Cheque payments.';
        END IF;
        IF p_bank_name IS NULL OR TRIM(p_bank_name) = '' THEN
            RAISE EXCEPTION 'Bank name is required for Cheque payments.';
        END IF;
        v_ref := COALESCE(NULLIF(TRIM(p_reference_no), ''), 'CHQ#' || TRIM(p_cheque_no) || ' (' || TRIM(p_bank_name) || ')');
    ELSIF p_payment_mode = 'NEFT' THEN
        IF p_reference_no IS NULL OR TRIM(p_reference_no) = '' THEN
            RAISE EXCEPTION 'Transaction reference / UTR is required for NEFT / RTGS payments.';
        END IF;
        v_ref := TRIM(p_reference_no);
    ELSE -- UPI
        v_ref := COALESCE(NULLIF(TRIM(p_reference_no), ''), 'UPI-TXN-' || TO_CHAR(NOW(), 'YYYYMMDD-HH24MISS'));
    END IF;

    INSERT INTO public.sales_payments (
        id, customer_id, invoice_id, payment_date,
        amount_paisa, payment_mode, reference_no,
        bank_name, cheque_no, cheque_date, clearing_status,
        created_by
    ) VALUES (
        v_payment_id, p_customer_id, p_invoice_id, p_payment_date,
        p_amount_paisa, p_payment_mode, v_ref,
        p_bank_name, p_cheque_no, p_cheque_date, COALESCE(p_clearing_status, 'CLEARED'),
        v_caller_id
    );

    -- Calculate Updated Customer Outstanding Balance
    SELECT COALESCE(SUM(total_amount_paisa), 0) INTO v_total_invoiced
    FROM public.sales_invoices 
    WHERE customer_id = p_customer_id AND status = 'POSTED';

    SELECT COALESCE(SUM(total_amount_paisa), 0) INTO v_total_credited
    FROM public.credit_notes 
    WHERE customer_id = p_customer_id;

    v_net_billed := v_total_invoiced - v_total_credited;

    SELECT COALESCE(SUM(amount_paisa), 0) INTO v_total_paid
    FROM public.sales_payments 
    WHERE customer_id = p_customer_id;

    v_outstanding := v_net_billed - v_total_paid;

    -- Transactional Audit Log
    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'sales_payments', v_payment_id, 'PAYMENT_RECORD',
        NULL,
        jsonb_build_object(
            'customer_id', p_customer_id,
            'invoice_id', p_invoice_id,
            'amount_paisa', p_amount_paisa,
            'payment_mode', p_payment_mode,
            'reference_no', v_ref,
            'bank_name', p_bank_name,
            'cheque_no', p_cheque_no,
            'outstanding_balance_paisa', v_outstanding
        ),
        v_caller_id
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'payment_id', v_payment_id,
        'customer_id', p_customer_id,
        'invoice_id', p_invoice_id,
        'amount_paid_paisa', p_amount_paisa,
        'payment_mode', p_payment_mode,
        'reference_no', v_ref,
        'total_invoiced_paisa', v_total_invoiced,
        'total_paid_paisa', v_total_paid,
        'outstanding_balance_paisa', v_outstanding,
        'message', 'Payment recorded successfully and credited to customer account.'
    );
END;
$$;
GRANT EXECUTE ON FUNCTION public.rpc_record_customer_payment(UUID, UUID, BIGINT, payment_mode, VARCHAR, DATE, VARCHAR, VARCHAR, DATE, VARCHAR) TO authenticated, service_role;


-- 6. rpc_receive_sales_return Supporting Condition Inspection (Resalable vs Damaged)
DROP FUNCTION IF EXISTS public.rpc_receive_sales_return(UUID, VARCHAR, TEXT, JSONB);

CREATE OR REPLACE FUNCTION public.rpc_receive_sales_return(
    p_invoice_id UUID,
    p_condition VARCHAR DEFAULT 'RESALABLE',
    p_remarks TEXT DEFAULT NULL,
    p_items JSONB DEFAULT NULL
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
    v_is_resalable BOOLEAN;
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

    SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.goods_return_receipts;
    v_receipt_no := 'RET-' || TO_CHAR(CURRENT_DATE, 'YYYY') || '-' || LPAD(v_seq::TEXT, 4, '0');

    v_is_resalable := UPPER(TRIM(p_condition)) IN ('RESALABLE', 'INSPECTED_GOOD', 'GOOD');

    INSERT INTO public.goods_return_receipts (
        id, receipt_no, invoice_id, return_date,
        inspected_by, condition, remarks
    ) VALUES (
        v_receipt_id, v_receipt_no, p_invoice_id, CURRENT_DATE,
        v_caller_id, UPPER(TRIM(p_condition)), p_remarks
    );

    -- Only resalable returns increase sellable inventory and create a cost layer
    IF v_is_resalable THEN
        FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
        LOOP
            v_item_id := (v_item->>'item_id')::UUID;
            v_input_qty := (v_item->>'quantity')::NUMERIC;
            v_unit := (v_item->>'unit')::unit_type;

            SELECT * INTO v_item_record FROM public.items WHERE id = v_item_id;
            v_canonical_qty := public.convert_to_canonical_unit(v_item_id, v_input_qty, v_unit);

            SELECT COALESCE(ROUND(SUM(allocated_cost_paisa) / SUM(quantity_consumed)), 0) INTO v_est_unit_cost
            FROM public.sales_invoice_cost_allocations 
            WHERE sales_invoice_id = p_invoice_id AND item_id = v_item_id;

            v_ledger_id := gen_random_uuid();
            INSERT INTO public.inventory_ledger (
                id, item_id, movement_type, quantity_delta, unit,
                unit_cost_paisa, total_cost_paisa,
                goods_return_receipt_id, created_by, remarks
            ) VALUES (
                v_ledger_id, v_item_id, 'SALES_RETURN_RECEIPT', v_canonical_qty, v_item_record.canonical_unit,
                v_est_unit_cost, ROUND(v_canonical_qty * v_est_unit_cost),
                v_receipt_id, v_caller_id, 'Restocked resalable return from receipt ' || v_receipt_no
            );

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
    ELSE
        -- Damaged / Scrap: Goods were physically returned but are unsellable.
        -- We record the receipt voucher, but do NOT increment sellable stock or create a cost layer.
        -- Optionally, if items are provided, log a zero-delta or damage remark in audit.
        NULL;
    END IF;

    -- Transactional Audit Log
    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'goods_return_receipts', v_receipt_id, 'RETURN_RECEIVE',
        NULL,
        jsonb_build_object(
            'receipt_no', v_receipt_no,
            'invoice_id', p_invoice_id,
            'condition', UPPER(TRIM(p_condition)),
            'stock_restored', v_is_resalable
        ),
        v_caller_id
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'return_receipt_id', v_receipt_id,
        'receipt_no', v_receipt_no,
        'condition', UPPER(TRIM(p_condition)),
        'stock_restored', v_is_resalable,
        'message', CASE 
            WHEN v_is_resalable THEN 'Physical return inspected: Resalable goods restored to inventory.'
            ELSE 'Physical return inspected: Damaged/scrap goods logged. Sellable inventory remains unchanged.'
        END
    );
END;
$$;
GRANT EXECUTE ON FUNCTION public.rpc_receive_sales_return(UUID, VARCHAR, TEXT, JSONB) TO authenticated, service_role;


-- 7. RECONCILED VIEW: view_customer_receivables_aging
-- Accurately accounts for invoices (both active and credited/cancelled), credit notes, and preserved customer payments
CREATE OR REPLACE VIEW public.view_customer_receivables_aging AS
SELECT 
    c.id AS customer_id,
    c.name AS customer_name,
    c.customer_type,
    c.state_code,
    c.gstin,
    COALESCE(inv.total_invoiced_paisa, 0) AS total_invoiced_paisa,
    COALESCE(cn.total_credited_paisa, 0) AS total_credited_paisa,
    (COALESCE(inv.total_invoiced_paisa, 0) - COALESCE(cn.total_credited_paisa, 0)) AS net_billed_paisa,
    COALESCE(pay.total_paid_paisa, 0) AS total_paid_paisa,
    GREATEST(0, (COALESCE(inv.total_invoiced_paisa, 0) - COALESCE(cn.total_credited_paisa, 0)) - COALESCE(pay.total_paid_paisa, 0)) AS outstanding_balance_paisa,
    GREATEST(0, COALESCE(pay.total_paid_paisa, 0) - (COALESCE(inv.total_invoiced_paisa, 0) - COALESCE(cn.total_credited_paisa, 0))) AS customer_credit_due_paisa,
    COALESCE(aging.current_0_30_paisa, 0) AS current_0_30_paisa,
    COALESCE(aging.days_31_60_paisa, 0) AS days_31_60_paisa,
    COALESCE(aging.days_61_90_paisa, 0) AS days_61_90_paisa,
    COALESCE(aging.over_90_paisa, 0) AS over_90_paisa
FROM public.customers c
LEFT JOIN (
    SELECT customer_id, SUM(total_amount_paisa) AS total_invoiced_paisa
    FROM public.sales_invoices
    WHERE status IN ('POSTED', 'CANCELLED')
    GROUP BY customer_id
) inv ON inv.customer_id = c.id
LEFT JOIN (
    SELECT customer_id, SUM(total_amount_paisa) AS total_credited_paisa
    FROM public.credit_notes
    GROUP BY customer_id
) cn ON cn.customer_id = c.id
LEFT JOIN (
    SELECT customer_id, SUM(amount_paisa) AS total_paid_paisa
    FROM public.sales_payments
    GROUP BY customer_id
) pay ON pay.customer_id = c.id
LEFT JOIN (
    SELECT 
        customer_id,
        SUM(CASE WHEN (CURRENT_DATE - invoice_date) <= 30 THEN total_amount_paisa ELSE 0 END) AS current_0_30_paisa,
        SUM(CASE WHEN (CURRENT_DATE - invoice_date) BETWEEN 31 AND 60 THEN total_amount_paisa ELSE 0 END) AS days_31_60_paisa,
        SUM(CASE WHEN (CURRENT_DATE - invoice_date) BETWEEN 61 AND 90 THEN total_amount_paisa ELSE 0 END) AS days_61_90_paisa,
        SUM(CASE WHEN (CURRENT_DATE - invoice_date) > 90 THEN total_amount_paisa ELSE 0 END) AS over_90_paisa
    FROM public.sales_invoices
    WHERE status = 'POSTED'
    GROUP BY customer_id
) aging ON aging.customer_id = c.id
WHERE (COALESCE(inv.total_invoiced_paisa, 0) > 0 OR COALESCE(pay.total_paid_paisa, 0) > 0);

GRANT SELECT ON public.view_customer_receivables_aging TO authenticated;

