-- Migration: 20240401000005_phase2_production_purchase_backend.sql
-- Description: Unit conversion helpers, purchase recording RPC, and atomic production run RPC with FIFO costing
-- Author: Engineering Team

-- 1. STANDARD UNIT CONVERSIONS
INSERT INTO public.unit_conversions (item_id, from_unit, to_unit, factor) VALUES
(NULL, 'GRAM', 'KG', 0.001000),
(NULL, 'KG', 'GRAM', 1000.000000),
(NULL, 'CARTON', 'PACKET', 20.000000),
(NULL, 'PACKET', 'CARTON', 0.050000)
ON CONFLICT DO NOTHING;

-- 2. UNIT CONVERSION HELPER FUNCTION
CREATE OR REPLACE FUNCTION public.convert_to_canonical_unit(
    p_item_id UUID,
    p_qty NUMERIC,
    p_from_unit unit_type
) 
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_canonical unit_type;
    v_factor NUMERIC;
BEGIN
    SELECT canonical_unit INTO v_canonical FROM public.items WHERE id = p_item_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Item not found for conversion: %', p_item_id;
    END IF;

    IF p_from_unit = v_canonical THEN
        RETURN p_qty;
    END IF;

    -- Weight conversions
    IF p_from_unit = 'GRAM' AND v_canonical = 'KG' THEN
        RETURN p_qty * 0.001000;
    ELSIF p_from_unit = 'KG' AND v_canonical = 'GRAM' THEN
        RETURN p_qty * 1000.000000;
    END IF;

    -- Lookup item-specific or global conversion factor
    SELECT factor INTO v_factor 
    FROM public.unit_conversions 
    WHERE (item_id = p_item_id OR item_id IS NULL)
      AND from_unit = p_from_unit 
      AND to_unit = v_canonical
    ORDER BY item_id NULLS LAST 
    LIMIT 1;

    IF v_factor IS NOT NULL THEN
        RETURN p_qty * v_factor;
    END IF;

    RAISE EXCEPTION 'Cannot convert from % to canonical unit % for item %', p_from_unit, v_canonical, p_item_id;
END;
$$;

REVOKE ALL ON FUNCTION public.convert_to_canonical_unit(UUID, NUMERIC, unit_type) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.convert_to_canonical_unit(UUID, NUMERIC, unit_type) TO authenticated, service_role;

-- 3. ATOMIC PURCHASE RECORDING RPC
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

        -- 3. Create FIFO Cost Layer
        INSERT INTO public.inventory_cost_layers (
            item_id, source_ledger_id, initial_qty, remaining_qty,
            unit, unit_cost_paisa, created_at
        ) VALUES (
            v_item_id, v_ledger_id, v_canonical_qty, v_canonical_qty,
            v_canonical_unit, v_rate_paisa, p_invoice_date::TIMESTAMPTZ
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

REVOKE ALL ON FUNCTION public.rpc_record_purchase(UUID, VARCHAR, DATE, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_record_purchase(UUID, VARCHAR, DATE, JSONB) TO authenticated, service_role;

-- 4. ATOMIC PRODUCTION RUN POSTING RPC WITH FIFO COSTING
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

        -- Deplete FIFO cost layers for this raw material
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
            v_layer_cost_paisa := ROUND(v_consume_qty * v_layer.unit_cost_paisa);

            -- Deduct from layer
            UPDATE public.inventory_cost_layers 
            SET remaining_qty = remaining_qty - v_consume_qty 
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
        v_layer_cost_paisa := ROUND(v_consume_qty * v_layer.unit_cost_paisa);

        UPDATE public.inventory_cost_layers 
        SET remaining_qty = remaining_qty - v_consume_qty 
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
        v_layer_cost_paisa := ROUND(v_consume_qty * v_layer.unit_cost_paisa);

        UPDATE public.inventory_cost_layers 
        SET remaining_qty = remaining_qty - v_consume_qty 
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

    -- 10. Create New Finished Goods FIFO Cost Layer
    INSERT INTO public.inventory_cost_layers (
        item_id, source_ledger_id, initial_qty, remaining_qty,
        unit, unit_cost_paisa, created_at
    ) VALUES (
        v_bom.finished_good_id, v_fg_ledger_id, p_output_qty, p_output_qty,
        v_bom.expected_output_unit, v_cost_per_packet_paisa, p_run_date::TIMESTAMPTZ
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

REVOKE ALL ON FUNCTION public.rpc_post_production_run(UUID, DATE, JSONB, NUMERIC, NUMERIC, NUMERIC, BIGINT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_production_run(UUID, DATE, JSONB, NUMERIC, NUMERIC, NUMERIC, BIGINT, BIGINT) TO authenticated, service_role;
