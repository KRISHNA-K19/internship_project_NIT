-- Migration: 20240401000008_ui_support_and_production_purchase.sql
-- Description: Allow Production Supervisors to record purchase entries and view purchases in UI
-- Author: Engineering Team

-- 1. Update RLS policies on purchase_invoices and purchase_invoice_items to include 'production'
DROP POLICY IF EXISTS "purchases_select" ON public.purchase_invoices;
CREATE POLICY "purchases_select" ON public.purchase_invoices
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'production'));

DROP POLICY IF EXISTS "purchase_items_select" ON public.purchase_invoice_items;
CREATE POLICY "purchase_items_select" ON public.purchase_invoice_items
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'production'));

-- 2. Update rpc_record_purchase to allow 'production' in addition to 'admin'
CREATE OR REPLACE FUNCTION public.rpc_record_purchase(
    p_vendor_id UUID,
    p_vendor_invoice_no VARCHAR,
    p_invoice_date DATE,
    p_items JSONB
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
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role NOT IN ('admin', 'production') THEN
        RAISE EXCEPTION 'Access denied: Only administrators and production supervisors can record purchases. Caller role: %', v_caller_role;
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
        'purchase_invoice_id', v_invoice_id,
        'taxable_amount_paisa', v_total_taxable_paisa,
        'gst_amount_paisa', v_total_gst_paisa,
        'total_amount_paisa', v_grand_total_paisa
    );
END;
$$;
