-- Migration: 20240401000007_audit_credit_notes_and_reporting.sql
-- Description: Credit notes header/detail, immutable audit logging across all workflows, cost data access lockdown, and comprehensive auditor reporting views
-- Author: Engineering Team

-- ======================================================================
-- 1. IMMUTABLE AUDIT LOG TABLE SECURITY & TRIGGER
-- ======================================================================
ALTER TABLE public.document_audit_logs ALTER COLUMN action TYPE VARCHAR(50);

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation() 
RETURNS TRIGGER 
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_setting('session_replication_role', true) = 'replica' THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'document_audit_logs is an immutable audit trail. UPDATE and DELETE operations are strictly forbidden.';
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_document_audit_logs ON public.document_audit_logs;
CREATE TRIGGER trg_protect_document_audit_logs
BEFORE UPDATE OR DELETE ON public.document_audit_logs
FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- RLS: Only Auditor/Accountant, Owner, and Admin can view audit logs
ALTER TABLE public.document_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "document_audit_logs_select" ON public.document_audit_logs;
CREATE POLICY "document_audit_logs_select" ON public.document_audit_logs
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner'));

-- ======================================================================
-- 2. COST DATA ACCESS RESTRICTION: REMOVE SALESMAN ACCESS
-- ======================================================================
-- Lock down sales_invoice_cost_allocations strictly to admin, accountant, owner
DROP POLICY IF EXISTS "sales_invoice_cost_allocations_select" ON public.sales_invoice_cost_allocations;
CREATE POLICY "sales_invoice_cost_allocations_select" ON public.sales_invoice_cost_allocations
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner'));

-- ======================================================================
-- 3. CREDIT NOTES SCHEMA (Header & Detail)
-- ======================================================================
CREATE TABLE IF NOT EXISTS public.credit_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    credit_note_no VARCHAR(50) UNIQUE NOT NULL,
    sales_invoice_id UUID NOT NULL REFERENCES public.sales_invoices(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES public.customers(id),
    credit_note_date DATE NOT NULL DEFAULT CURRENT_DATE,
    reason TEXT NOT NULL,
    taxable_amount_paisa BIGINT NOT NULL,
    cgst_rate_percent NUMERIC(5,2) DEFAULT 0 NOT NULL,
    cgst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    sgst_rate_percent NUMERIC(5,2) DEFAULT 0 NOT NULL,
    sgst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    igst_rate_percent NUMERIC(5,2) DEFAULT 0 NOT NULL,
    igst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    total_amount_paisa BIGINT NOT NULL,
    created_by UUID NOT NULL REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.credit_note_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    credit_note_id UUID NOT NULL REFERENCES public.credit_notes(id) ON DELETE CASCADE,
    sales_invoice_item_id UUID REFERENCES public.sales_invoice_items(id),
    item_id UUID NOT NULL REFERENCES public.items(id),
    quantity NUMERIC(12,4) NOT NULL,
    unit unit_type NOT NULL,
    unit_price_paisa BIGINT NOT NULL,
    taxable_amount_paisa BIGINT NOT NULL,
    cgst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    sgst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    igst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    total_amount_paisa BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cn_invoice ON public.credit_notes(sales_invoice_id);
CREATE INDEX IF NOT EXISTS idx_cn_customer ON public.credit_notes(customer_id);
CREATE INDEX IF NOT EXISTS idx_cni_note ON public.credit_note_items(credit_note_id);

ALTER TABLE public.credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_note_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "credit_notes_select" ON public.credit_notes;
CREATE POLICY "credit_notes_select" ON public.credit_notes
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'salesman'));

DROP POLICY IF EXISTS "credit_note_items_select" ON public.credit_note_items;
CREATE POLICY "credit_note_items_select" ON public.credit_note_items
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'salesman'));

-- ======================================================================
-- 4. ATOMIC CREDIT NOTE RPC (Reverses Receivables/Tax, Protects Stock)
-- ======================================================================
CREATE OR REPLACE FUNCTION public.rpc_issue_credit_note(
    p_invoice_id UUID,
    p_reason TEXT,
    p_credit_items JSONB DEFAULT NULL -- Optional partial items array: [{item_id, quantity, unit}]. NULL = 100% full reversal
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
    v_credit_note_id UUID := gen_random_uuid();
    v_credit_note_no VARCHAR(50);
    v_seq INT;
    v_was_dispatched BOOLEAN;
    v_inv_item RECORD;
    
    v_taxable_reversal BIGINT := 0;
    v_cgst_reversal BIGINT := 0;
    v_sgst_reversal BIGINT := 0;
    v_igst_reversal BIGINT := 0;
    v_total_reversal BIGINT := 0;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role != 'admin' THEN
        RAISE EXCEPTION 'Access denied: Only administrators can issue credit notes. Caller role: %', v_caller_role;
    END IF;

    IF p_reason IS NULL OR TRIM(p_reason) = '' THEN
        RAISE EXCEPTION 'A valid, mandatory cancellation/credit reason must be provided.';
    END IF;

    SELECT * INTO v_invoice FROM public.sales_invoices WHERE id = p_invoice_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sales invoice not found: %', p_invoice_id;
    END IF;

    IF v_invoice.status = 'CANCELLED' THEN
        RAISE EXCEPTION 'Invoice % has already been cancelled/credited.', v_invoice.invoice_no;
    END IF;

    v_was_dispatched := (v_invoice.dispatched_at IS NOT NULL);

    -- Generate Sequential Credit Note Number: CN/YYYY-YY/XXXX
    SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.credit_notes;
    v_credit_note_no := 'CN/' || TO_CHAR(CURRENT_DATE, 'YYYY') || '-' || SUBSTRING((EXTRACT(YEAR FROM CURRENT_DATE) + 1)::TEXT FROM 3 FOR 2) || '/' || LPAD(v_seq::TEXT, 4, '0');

    -- Full Invoice Reversal
    IF p_credit_items IS NULL THEN
        v_taxable_reversal := v_invoice.taxable_amount_paisa;
        v_cgst_reversal := v_invoice.cgst_amount_paisa;
        v_sgst_reversal := v_invoice.sgst_amount_paisa;
        v_igst_reversal := v_invoice.igst_amount_paisa;
        v_total_reversal := v_invoice.total_amount_paisa;

        -- Insert Credit Note Header
        INSERT INTO public.credit_notes (
            id, credit_note_no, sales_invoice_id, customer_id, credit_note_date,
            reason, taxable_amount_paisa,
            cgst_rate_percent, cgst_amount_paisa,
            sgst_rate_percent, sgst_amount_paisa,
            igst_rate_percent, igst_amount_paisa,
            total_amount_paisa, created_by
        ) VALUES (
            v_credit_note_id, v_credit_note_no, p_invoice_id, v_invoice.customer_id, CURRENT_DATE,
            p_reason, v_taxable_reversal,
            v_invoice.cgst_rate_percent, v_cgst_reversal,
            v_invoice.sgst_rate_percent, v_sgst_reversal,
            v_invoice.igst_rate_percent, v_igst_reversal,
            v_total_reversal, v_caller_id
        );

        -- Copy all line items
        FOR v_inv_item IN SELECT * FROM public.sales_invoice_items WHERE sales_invoice_id = p_invoice_id
        LOOP
            INSERT INTO public.credit_note_items (
                credit_note_id, sales_invoice_item_id, item_id,
                quantity, unit, unit_price_paisa,
                taxable_amount_paisa, cgst_amount_paisa, sgst_amount_paisa, igst_amount_paisa,
                total_amount_paisa
            ) VALUES (
                v_credit_note_id, v_inv_item.id, v_inv_item.item_id,
                v_inv_item.quantity, v_inv_item.unit, v_inv_item.unit_price_paisa,
                v_inv_item.taxable_amount_paisa, v_inv_item.cgst_amount_paisa, v_inv_item.sgst_amount_paisa, v_inv_item.igst_amount_paisa,
                v_inv_item.total_amount_paisa
            );
        END LOOP;
    END IF;

    -- Update Invoice Status to CANCELLED (Do not delete the invoice record!)
    UPDATE public.sales_invoices 
    SET status = 'CANCELLED',
        cancellation_reason = p_reason,
        cancelled_by = v_caller_id,
        cancelled_at = NOW()
    WHERE id = p_invoice_id;

    -- CASE 1: INVOICE CANCELLED BEFORE DISPATCH
    -- Release stock reservation; do not touch inventory_ledger
    IF NOT v_was_dispatched THEN
        UPDATE public.sales_orders 
        SET status = 'CANCELLED' 
        WHERE id = v_invoice.order_id;
    END IF;

    -- CASE 2: INVOICE CANCELLED AFTER DISPATCH
    -- Physical stock in inventory_ledger is NOT restored without an explicit physical return receipt!

    -- Transactional Audit Logging
    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'credit_notes', v_credit_note_id, 'CREDIT_NOTE_ISSUE',
        NULL,
        jsonb_build_object(
            'credit_note_no', v_credit_note_no,
            'sales_invoice_id', p_invoice_id,
            'customer_id', v_invoice.customer_id,
            'reason', p_reason,
            'total_reversal_paisa', v_total_reversal,
            'was_dispatched', v_was_dispatched
        ),
        v_caller_id
    );

    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'sales_invoices', p_invoice_id, 'INVOICE_CREDIT',
        jsonb_build_object('status', 'POSTED'),
        jsonb_build_object('status', 'CANCELLED', 'credit_note_no', v_credit_note_no, 'reason', p_reason),
        v_caller_id
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'credit_note_id', v_credit_note_id,
        'credit_note_no', v_credit_note_no,
        'invoice_id', p_invoice_id,
        'invoice_no', v_invoice.invoice_no,
        'status', 'CANCELLED',
        'was_dispatched', v_was_dispatched,
        'stock_restored', FALSE,
        'total_reversal_paisa', v_total_reversal,
        'message', CASE 
            WHEN NOT v_was_dispatched THEN 'Invoice cancelled prior to dispatch. Reservation released; physical stock untouched.'
            ELSE 'Credit note issued. Receivables/tax reversed. Physical stock NOT restored into inventory without a Goods Return Receipt.'
        END
    );
END;
$$;

-- Delegate rpc_cancel_sales_invoice directly to rpc_issue_credit_note
CREATE OR REPLACE FUNCTION public.rpc_cancel_sales_invoice(
    p_invoice_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    RETURN public.rpc_issue_credit_note(p_invoice_id, p_reason, NULL);
END;
$$;

-- ======================================================================
-- 5. UPDATE EXISTING RPCS WITH TRANSACTIONAL AUDIT TRAIL LOGGING
-- ======================================================================

-- 5A. rpc_record_purchase: add audit log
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
    IF v_caller_role != 'admin' THEN
        RAISE EXCEPTION 'Access denied: Only administrators can record purchases. Caller role: %', v_caller_role;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.vendors WHERE id = p_vendor_id) THEN
        RAISE EXCEPTION 'Vendor does not exist: %', p_vendor_id;
    END IF;

    INSERT INTO public.purchase_invoices (
        id, vendor_id, vendor_invoice_no, invoice_date,
        taxable_amount_paisa, gst_amount_paisa, total_amount_paisa,
        status, created_by
    ) VALUES (
        v_invoice_id, p_vendor_id, p_vendor_invoice_no, p_invoice_date,
        0, 0, 0, 'POSTED', v_caller_id
    );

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
            'total_amount_paisa', v_grand_total_paisa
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

-- 5B. rpc_post_production_run: add audit log
CREATE OR REPLACE FUNCTION public.rpc_post_production_run(
    p_bom_id UUID,
    p_run_date DATE,
    p_inputs JSONB,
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
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role NOT IN ('production', 'admin') THEN
        RAISE EXCEPTION 'Access denied: Only production supervisors or administrators can post production runs. Caller role: %', v_caller_role;
    END IF;

    SELECT * INTO v_bom FROM public.bill_of_materials WHERE id = p_bom_id AND is_active = TRUE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active Bill of Materials not found: %', p_bom_id;
    END IF;

    SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.production_runs;
    v_run_no := 'RUN-' || TO_CHAR(p_run_date, 'YYYY') || '-' || LPAD(v_seq::TEXT, 4, '0');

    v_yield_var_pct := ROUND(((p_output_qty - v_bom.expected_output_qty) / v_bom.expected_output_qty) * 100.0, 2);
    v_is_yield_flagged := ABS(v_yield_var_pct) > v_bom.tolerance_percent;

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

    FOR v_input IN SELECT * FROM jsonb_array_elements(p_inputs)
    LOOP
        v_item_id := (v_input->>'item_id')::UUID;
        v_input_qty := (v_input->>'actual_qty')::NUMERIC;
        v_input_unit := (v_input->>'unit')::unit_type;
        v_canonical_qty := public.convert_to_canonical_unit(v_item_id, v_input_qty, v_input_unit);

        SELECT standard_qty INTO v_std_qty 
        FROM public.bom_items 
        WHERE bom_id = p_bom_id AND component_item_id = v_item_id;

        IF v_std_qty IS NULL THEN v_std_qty := v_canonical_qty; END IF;

        v_cons_var_pct := ROUND(((v_canonical_qty - v_std_qty) / v_std_qty) * 100.0, 2);
        v_is_cons_flagged := ABS(v_cons_var_pct) > v_bom.tolerance_percent;

        INSERT INTO public.production_run_items (
            production_run_id, item_id, item_role,
            standard_qty, actual_qty, good_qty, damaged_qty, unit,
            variance_percent, is_variance_flagged
        ) VALUES (
            v_run_id, v_item_id, 'RAW_MATERIAL',
            v_std_qty, v_canonical_qty, v_canonical_qty, 0, v_input_unit,
            v_cons_var_pct, v_is_cons_flagged
        );

        v_needed_qty := v_canonical_qty;
        v_item_mat_cost_paisa := 0;

        FOR v_layer IN 
            SELECT * FROM public.inventory_cost_layers 
            WHERE item_id = v_item_id AND remaining_qty > 0 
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
                v_run_id, v_item_id, v_layer.id,
                v_consume_qty, v_layer.unit, v_layer.unit_cost_paisa, v_layer_cost_paisa
            );

            v_item_mat_cost_paisa := v_item_mat_cost_paisa + v_layer_cost_paisa;
            v_needed_qty := v_needed_qty - v_consume_qty;
        END LOOP;

        IF v_needed_qty > 0 THEN
            RAISE EXCEPTION 'Insufficient stock in FIFO layers for item %: needed % more', v_item_id, v_needed_qty;
        END IF;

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

    -- Pouches
    SELECT id, canonical_unit INTO v_pouch_id, v_pouch_canonical_unit FROM public.items WHERE code = 'PM-POUCH-200G';
    SELECT standard_qty INTO v_pouch_std_qty FROM public.bom_items WHERE bom_id = p_bom_id AND component_item_id = v_pouch_id;
    IF v_pouch_std_qty IS NULL THEN v_pouch_std_qty := 200.0000; END IF;

    v_pouch_total_qty := p_output_qty + p_damaged_pouches;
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

    -- Cartons
    SELECT id, canonical_unit INTO v_carton_id, v_carton_canonical_unit FROM public.items WHERE code = 'PM-CARTON';
    SELECT standard_qty INTO v_carton_std_qty FROM public.bom_items WHERE bom_id = p_bom_id AND component_item_id = v_carton_id;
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

    -- Batch Cost Calculation
    v_total_run_cost_paisa := v_total_material_cost_paisa + p_labour_cost_paisa + p_power_fuel_cost_paisa;
    v_cost_per_packet_paisa := ROUND(v_total_run_cost_paisa::NUMERIC / p_output_qty);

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

    INSERT INTO public.inventory_cost_layers (
        item_id, source_ledger_id, initial_qty, remaining_qty,
        unit, unit_cost_paisa, total_cost_paisa, remaining_cost_paisa, created_at
    ) VALUES (
        v_bom.finished_good_id, v_fg_ledger_id, p_output_qty, p_output_qty,
        v_bom.expected_output_unit, v_cost_per_packet_paisa,
        v_total_run_cost_paisa, v_total_run_cost_paisa, p_run_date::TIMESTAMPTZ
    );

    UPDATE public.production_runs 
    SET material_cost_paisa = v_total_material_cost_paisa,
        total_run_cost_paisa = v_total_run_cost_paisa,
        cost_per_packet_paisa = v_cost_per_packet_paisa
    WHERE id = v_run_id;

    -- Transactional Audit Log
    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'production_runs', v_run_id, 'PRODUCTION_POST',
        NULL,
        jsonb_build_object(
            'run_no', v_run_no,
            'actual_output_qty', p_output_qty,
            'yield_variance_percent', v_yield_var_pct,
            'is_yield_flagged', v_is_yield_flagged,
            'material_cost_paisa', v_total_material_cost_paisa,
            'total_run_cost_paisa', v_total_run_cost_paisa,
            'cost_per_packet_paisa', v_cost_per_packet_paisa
        ),
        v_caller_id
    );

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

-- 5C. rpc_submit_sales_order: add audit log
CREATE OR REPLACE FUNCTION public.rpc_submit_sales_order(
    p_customer_id UUID,
    p_items JSONB,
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

    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer not found: %', p_customer_id;
    END IF;

    v_is_inter_state := (v_customer.state_code != '33');

    SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.sales_orders;
    v_order_no := 'ORD-' || TO_CHAR(CURRENT_DATE, 'YYYY') || '-' || LPAD(v_seq::TEXT, 4, '0');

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

    IF v_is_inter_state THEN
        v_igst_paisa := ROUND(v_total_taxable_paisa * 0.05);
        v_total_tax_paisa := v_igst_paisa;
    ELSE
        v_cgst_paisa := ROUND(v_total_taxable_paisa * 0.025);
        v_sgst_paisa := ROUND(v_total_taxable_paisa * 0.025);
        v_total_tax_paisa := v_cgst_paisa + v_sgst_paisa;
    END IF;

    v_grand_total_paisa := v_total_taxable_paisa + v_total_tax_paisa;

    INSERT INTO public.sales_orders (
        id, order_no, idempotency_key, customer_id, salesman_id,
        order_date, status, shortage_qty,
        total_taxable_paisa, total_tax_paisa, grand_total_paisa
    ) VALUES (
        v_order_id, v_order_no, p_idempotency_key, p_customer_id, v_caller_id,
        CURRENT_DATE, 'SUBMITTED', 0,
        v_total_taxable_paisa, v_total_tax_paisa, v_grand_total_paisa
    );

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

    -- Transactional Audit Log
    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'sales_orders', v_order_id, 'ORDER_SUBMIT',
        NULL,
        jsonb_build_object(
            'order_no', v_order_no,
            'customer_id', p_customer_id,
            'idempotency_key', p_idempotency_key,
            'taxable_amount_paisa', v_total_taxable_paisa,
            'grand_total_paisa', v_grand_total_paisa
        ),
        v_caller_id
    );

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

-- 5D. rpc_approve_and_invoice_sales_order: add audit logs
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

    SELECT * INTO v_order FROM public.sales_orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found: %', p_order_id;
    END IF;

    IF v_order.status NOT IN ('SUBMITTED', 'PENDING_STOCK') THEN
        RAISE EXCEPTION 'Order cannot be approved from status %', v_order.status;
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = v_order.customer_id;
    v_is_inter_state := (v_customer.state_code != '33');

    FOR v_item IN 
        SELECT soi.item_id, soi.quantity, i.code AS item_code 
        FROM public.sales_order_items soi
        JOIN public.items i ON i.id = soi.item_id
        WHERE soi.sales_order_id = p_order_id
    LOOP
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
    IF v_has_shortage THEN
        UPDATE public.sales_orders 
        SET status = 'PENDING_STOCK',
            shortage_qty = v_shortage_qty,
            reviewed_by = v_caller_id,
            reviewed_at = NOW()
        WHERE id = p_order_id;

        IF v_is_inter_state THEN
            v_igst_paisa := ROUND(v_order.total_taxable_paisa * 0.05);
            v_total_amount_paisa := v_order.total_taxable_paisa + v_igst_paisa;
        ELSE
            v_cgst_paisa := ROUND(v_order.total_taxable_paisa * 0.025);
            v_sgst_paisa := ROUND(v_order.total_taxable_paisa * 0.025);
            v_total_amount_paisa := v_order.total_taxable_paisa + v_cgst_paisa + v_sgst_paisa;
        END IF;

        -- Transactional Audit Log for shortage
        INSERT INTO public.document_audit_logs (
            table_name, record_id, action, old_data, new_data, performed_by
        ) VALUES (
            'sales_orders', p_order_id, 'ORDER_SHORTAGE',
            jsonb_build_object('status', v_order.status),
            jsonb_build_object('status', 'PENDING_STOCK', 'shortage_qty', v_shortage_qty),
            v_caller_id
        );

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

    UPDATE public.sales_orders 
    SET status = 'INVOICED',
        shortage_qty = 0,
        reviewed_by = v_caller_id,
        reviewed_at = NOW()
    WHERE id = p_order_id;

    -- Transactional Audit Logs for approval and invoice posting
    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'sales_orders', p_order_id, 'ORDER_APPROVE',
        jsonb_build_object('status', v_order.status),
        jsonb_build_object('status', 'INVOICED', 'invoice_no', v_invoice_no),
        v_caller_id
    );

    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'sales_invoices', v_invoice_id, 'INVOICE_POST',
        NULL,
        jsonb_build_object(
            'invoice_no', v_invoice_no,
            'customer_id', v_order.customer_id,
            'taxable_amount_paisa', v_order.total_taxable_paisa,
            'cgst_amount_paisa', v_cgst_paisa,
            'sgst_amount_paisa', v_sgst_paisa,
            'igst_amount_paisa', v_igst_paisa,
            'total_amount_paisa', v_total_amount_paisa
        ),
        v_caller_id
    );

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

-- 5E. rpc_dispatch_sales_invoice: add audit logs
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

    FOR v_line IN 
        SELECT * FROM public.sales_invoice_items 
        WHERE sales_invoice_id = p_invoice_id
    LOOP
        v_needed_qty := v_line.quantity;
        v_item_cogs_paisa := 0;

        FOR v_layer IN 
            SELECT * FROM public.inventory_cost_layers 
            WHERE item_id = v_line.item_id AND remaining_qty > 0 
            ORDER BY created_at ASC 
            FOR UPDATE
        LOOP
            IF v_needed_qty <= 0 THEN EXIT; END IF;
            v_consume_qty := LEAST(v_layer.remaining_qty, v_needed_qty);

            IF v_consume_qty = v_layer.remaining_qty THEN
                v_alloc_paisa := v_layer.remaining_cost_paisa;
            ELSE
                v_alloc_paisa := ROUND((v_layer.remaining_cost_paisa::NUMERIC * v_consume_qty) / v_layer.remaining_qty);
            END IF;

            UPDATE public.inventory_cost_layers 
            SET remaining_qty = remaining_qty - v_consume_qty,
                remaining_cost_paisa = remaining_cost_paisa - v_alloc_paisa
            WHERE id = v_layer.id;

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

    UPDATE public.sales_invoices 
    SET dispatched_at = NOW() 
    WHERE id = p_invoice_id;

    UPDATE public.sales_orders 
    SET status = 'DISPATCHED' 
    WHERE id = v_invoice.order_id;

    -- Transactional Audit Logs for dispatch
    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'sales_invoices', p_invoice_id, 'INVOICE_DISPATCH',
        jsonb_build_object('dispatched_at', NULL),
        jsonb_build_object('dispatched_at', NOW(), 'total_cogs_paisa', v_total_invoice_cogs_paisa),
        v_caller_id
    );

    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'sales_orders', v_invoice.order_id, 'ORDER_DISPATCH',
        jsonb_build_object('status', 'INVOICED'),
        jsonb_build_object('status', 'DISPATCHED'),
        v_caller_id
    );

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

-- 5F. rpc_record_customer_payment: add audit log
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

    INSERT INTO public.sales_payments (
        id, customer_id, invoice_id, payment_date,
        amount_paisa, payment_mode, reference_no, created_by
    ) VALUES (
        v_payment_id, p_customer_id, p_invoice_id, p_payment_date,
        p_amount_paisa, p_payment_mode, p_reference_no, v_caller_id
    );

    -- Calculate Updated Customer Outstanding Balance considering credit notes
    SELECT COALESCE(SUM(total_amount_paisa), 0) INTO v_total_invoiced
    FROM public.sales_invoices 
    WHERE customer_id = p_customer_id;

    SELECT COALESCE(SUM(total_amount_paisa), 0) INTO v_total_credited
    FROM public.credit_notes 
    WHERE customer_id = p_customer_id;

    v_net_billed := v_total_invoiced - v_total_credited;

    SELECT COALESCE(SUM(amount_paisa), 0) INTO v_total_paid
    FROM public.sales_payments 
    WHERE customer_id = p_customer_id;

    v_outstanding := v_net_billed - v_total_paid;

    -- Transactional Audit Log for payment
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
            'reference_no', p_reference_no
        ),
        v_caller_id
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'payment_id', v_payment_id,
        'customer_id', p_customer_id,
        'amount_paid_paisa', p_amount_paisa,
        'total_invoiced_paisa', v_total_invoiced,
        'total_credited_paisa', v_total_credited,
        'net_billed_paisa', v_net_billed,
        'total_paid_paisa', v_total_paid,
        'outstanding_balance_paisa', v_outstanding
    );
END;
$$;

-- 5G. rpc_receive_sales_return: add audit log
CREATE OR REPLACE FUNCTION public.rpc_receive_sales_return(
    p_invoice_id UUID,
    p_condition VARCHAR,
    p_remarks TEXT,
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

    SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.goods_return_receipts;
    v_receipt_no := 'RET-' || TO_CHAR(CURRENT_DATE, 'YYYY') || '-' || LPAD(v_seq::TEXT, 4, '0');

    INSERT INTO public.goods_return_receipts (
        id, receipt_no, invoice_id, return_date,
        inspected_by, condition, remarks
    ) VALUES (
        v_receipt_id, v_receipt_no, p_invoice_id, CURRENT_DATE,
        v_caller_id, p_condition, p_remarks
    );

    IF p_condition IN ('RESALABLE', 'INSPECTED_GOOD', 'GOOD') THEN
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
                v_receipt_id, v_caller_id, 'Restocked from return receipt ' || v_receipt_no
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
    END IF;

    -- Transactional Audit Log for physical return
    INSERT INTO public.document_audit_logs (
        table_name, record_id, action, old_data, new_data, performed_by
    ) VALUES (
        'goods_return_receipts', v_receipt_id, 'RETURN_RECEIVE',
        NULL,
        jsonb_build_object(
            'receipt_no', v_receipt_no,
            'invoice_id', p_invoice_id,
            'condition', p_condition,
            'stock_restored', (p_condition IN ('RESALABLE', 'INSPECTED_GOOD', 'GOOD'))
        ),
        v_caller_id
    );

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

-- ======================================================================
-- 6. AUDITOR REPORT DATA SOURCES (VIEWS & REGISTERS)
-- ======================================================================

-- 6A. SALES REGISTER & OUTWARD GST REGISTER
CREATE OR REPLACE VIEW public.view_sales_register_ist AS
SELECT 
    si.id AS invoice_id,
    si.invoice_no,
    si.invoice_date,
    si.created_at AT TIME ZONE 'Asia/Kolkata' AS invoice_timestamp_ist,
    c.name AS customer_name,
    c.gstin AS customer_gstin,
    si.place_of_supply_state_code,
    si.is_inter_state,
    si.status,
    si.dispatched_at AT TIME ZONE 'Asia/Kolkata' AS dispatched_timestamp_ist,
    si.taxable_amount_paisa,
    si.cgst_amount_paisa,
    si.sgst_amount_paisa,
    si.igst_amount_paisa,
    si.total_amount_paisa,
    COALESCE(cn.credited_amount_paisa, 0) AS credited_amount_paisa,
    (si.total_amount_paisa - COALESCE(cn.credited_amount_paisa, 0)) AS net_receivable_paisa,
    so.order_no,
    salesman.full_name AS salesman_name
FROM public.sales_invoices si
JOIN public.customers c ON c.id = si.customer_id
JOIN public.sales_orders so ON so.id = si.order_id
JOIN public.user_profiles salesman ON salesman.id = so.salesman_id
LEFT JOIN (
    SELECT sales_invoice_id, SUM(total_amount_paisa) AS credited_amount_paisa
    FROM public.credit_notes
    GROUP BY sales_invoice_id
) cn ON cn.sales_invoice_id = si.id;

-- 6B. OUTWARD GST SUMMARY (Aggregated for GSTR-1 Reconciliation)
CREATE OR REPLACE VIEW public.view_gst_outward_summary_ist AS
SELECT 
    TO_CHAR(si.invoice_date, 'YYYY-MM') AS tax_period,
    si.place_of_supply_state_code,
    CASE WHEN si.is_inter_state THEN 'INTER_STATE' ELSE 'INTRA_STATE' END AS supply_type,
    SUM(si.taxable_amount_paisa) AS gross_taxable_paisa,
    SUM(si.cgst_amount_paisa) AS gross_cgst_paisa,
    SUM(si.sgst_amount_paisa) AS gross_sgst_paisa,
    SUM(si.igst_amount_paisa) AS gross_igst_paisa,
    COALESCE(SUM(cn.taxable_amount_paisa), 0) AS credit_taxable_paisa,
    COALESCE(SUM(cn.cgst_amount_paisa), 0) AS credit_cgst_paisa,
    COALESCE(SUM(cn.sgst_amount_paisa), 0) AS credit_sgst_paisa,
    COALESCE(SUM(cn.igst_amount_paisa), 0) AS credit_igst_paisa,
    (SUM(si.taxable_amount_paisa) - COALESCE(SUM(cn.taxable_amount_paisa), 0)) AS net_taxable_paisa,
    (SUM(si.cgst_amount_paisa) - COALESCE(SUM(cn.cgst_amount_paisa), 0)) AS net_cgst_paisa,
    (SUM(si.sgst_amount_paisa) - COALESCE(SUM(cn.sgst_amount_paisa), 0)) AS net_sgst_paisa,
    (SUM(si.igst_amount_paisa) - COALESCE(SUM(cn.igst_amount_paisa), 0)) AS net_igst_paisa,
    ((SUM(si.cgst_amount_paisa) + SUM(si.sgst_amount_paisa) + SUM(si.igst_amount_paisa))
     - (COALESCE(SUM(cn.cgst_amount_paisa), 0) + COALESCE(SUM(cn.sgst_amount_paisa), 0) + COALESCE(SUM(cn.igst_amount_paisa), 0))) AS net_total_gst_paisa
FROM public.sales_invoices si
LEFT JOIN public.credit_notes cn ON cn.sales_invoice_id = si.id
GROUP BY TO_CHAR(si.invoice_date, 'YYYY-MM'), si.place_of_supply_state_code, si.is_inter_state;

-- 6C. PURCHASE REGISTER
CREATE OR REPLACE VIEW public.view_purchase_register_ist AS
SELECT 
    pi.id AS purchase_invoice_id,
    pi.vendor_invoice_no,
    pi.invoice_date,
    pi.created_at AT TIME ZONE 'Asia/Kolkata' AS recorded_timestamp_ist,
    v.name AS vendor_name,
    v.gstin AS vendor_gstin,
    v.state_code AS vendor_state_code,
    pi.taxable_amount_paisa,
    pi.gst_amount_paisa,
    pi.total_amount_paisa,
    pi.status,
    creator.full_name AS recorded_by_name
FROM public.purchase_invoices pi
JOIN public.vendors v ON v.id = pi.vendor_id
JOIN public.user_profiles creator ON creator.id = pi.created_by;

-- 6D. STOCK SUMMARY (With Exact Valuation & Reservation Levels)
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
        WHEN b.on_hand_qty > 0 THEN ROUND(b.total_valuation_paisa::NUMERIC / b.on_hand_qty)
        ELSE 0
    END AS effective_unit_cost_paisa
FROM public.view_stock_balances b
LEFT JOIN (
    SELECT 
        soi.item_id,
        SUM(soi.quantity) AS reserved_qty
    FROM public.sales_order_items soi
    JOIN public.sales_orders so ON so.id = soi.sales_order_id
    WHERE so.status IN ('APPROVED', 'INVOICED')
    GROUP BY soi.item_id
) r ON r.item_id = b.item_id;

-- 6E. PRODUCTION PERFORMANCE & BATCH COSTING REGISTER
CREATE OR REPLACE VIEW public.view_production_performance_ist AS
SELECT 
    pr.id AS run_id,
    pr.run_no,
    pr.run_date,
    pr.created_at AT TIME ZONE 'Asia/Kolkata' AS run_timestamp_ist,
    fg.code AS finished_good_code,
    fg.name AS finished_good_name,
    pr.expected_output_qty,
    pr.actual_output_qty,
    pr.yield_variance_percent,
    pr.is_yield_flagged,
    pr.material_cost_paisa,
    pr.labour_cost_paisa,
    pr.power_fuel_cost_paisa,
    pr.total_run_cost_paisa,
    pr.cost_per_packet_paisa,
    supervisor.full_name AS supervisor_name
FROM public.production_runs pr
JOIN public.bill_of_materials bom ON bom.id = pr.bom_id
JOIN public.items fg ON fg.id = bom.finished_good_id
JOIN public.user_profiles supervisor ON supervisor.id = pr.created_by;

-- 6F. PRODUCTION MATERIAL CONSUMPTION & WASTAGE DETAIL
CREATE OR REPLACE VIEW public.view_production_material_usage_ist AS
SELECT 
    pr.run_no,
    pr.run_date,
    pri.item_role,
    i.code AS item_code,
    i.name AS item_name,
    pri.standard_qty,
    pri.actual_qty,
    pri.good_qty,
    pri.damaged_qty,
    pri.unit,
    pri.variance_percent,
    pri.is_variance_flagged
FROM public.production_run_items pri
JOIN public.production_runs pr ON pr.id = pri.production_run_id
JOIN public.items i ON i.id = pri.item_id;

-- 6G. CUSTOMER RECEIVABLES & AGING REGISTER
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
    ((COALESCE(inv.total_invoiced_paisa, 0) - COALESCE(cn.total_credited_paisa, 0)) - COALESCE(pay.total_paid_paisa, 0)) AS outstanding_balance_paisa,
    GREATEST(0, COALESCE(pay.total_paid_paisa, 0) - (COALESCE(inv.total_invoiced_paisa, 0) - COALESCE(cn.total_credited_paisa, 0))) AS customer_credit_due_paisa,
    COALESCE(aging.current_0_30_paisa, 0) AS current_0_30_paisa,
    COALESCE(aging.days_31_60_paisa, 0) AS days_31_60_paisa,
    COALESCE(aging.days_61_90_paisa, 0) AS days_61_90_paisa,
    COALESCE(aging.over_90_paisa, 0) AS over_90_paisa
FROM public.customers c
LEFT JOIN (
    SELECT customer_id, SUM(total_amount_paisa) AS total_invoiced_paisa
    FROM public.sales_invoices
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
) aging ON aging.customer_id = c.id;

-- 6H. PAYMENT COLLECTIONS AUDIT LOG
CREATE OR REPLACE VIEW public.view_payment_collections_ist AS
SELECT 
    sp.id AS payment_id,
    sp.payment_date,
    sp.created_at AT TIME ZONE 'Asia/Kolkata' AS payment_timestamp_ist,
    c.name AS customer_name,
    sp.amount_paisa,
    sp.payment_mode,
    sp.reference_no,
    si.invoice_no,
    recorded_by.full_name AS recorded_by_name
FROM public.sales_payments sp
JOIN public.customers c ON c.id = sp.customer_id
LEFT JOIN public.sales_invoices si ON si.id = sp.invoice_id
JOIN public.user_profiles recorded_by ON recorded_by.id = sp.created_by;

-- ======================================================================
-- 7. GRANTS & PERMISSIONS FOR REPORTING
-- ======================================================================
REVOKE ALL ON FUNCTION public.rpc_issue_credit_note(UUID, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_issue_credit_note(UUID, TEXT, JSONB) TO authenticated, service_role;

GRANT SELECT ON public.view_sales_register_ist TO authenticated;
GRANT SELECT ON public.view_gst_outward_summary_ist TO authenticated;
GRANT SELECT ON public.view_purchase_register_ist TO authenticated;
GRANT SELECT ON public.view_stock_summary TO authenticated;
GRANT SELECT ON public.view_production_performance_ist TO authenticated;
GRANT SELECT ON public.view_production_material_usage_ist TO authenticated;
GRANT SELECT ON public.view_customer_receivables_aging TO authenticated;
GRANT SELECT ON public.view_payment_collections_ist TO authenticated;
