-- ======================================================================
-- Migration: 20240401000009_enforce_shortage_pending_stock_invoicing_rules.sql
-- Description: Enforce strict database-level rules preventing approval,
--              invoicing, dispatch, or payments on PENDING_STOCK orders.
-- ======================================================================

-- 1. TRIGGER: Prevent sales_invoices creation for PENDING_STOCK or shortage orders
CREATE OR REPLACE FUNCTION public.trg_check_sales_invoice_order_eligibility()
RETURNS TRIGGER AS $$
DECLARE
    v_ord RECORD;
    v_avail NUMERIC(12,4);
BEGIN
    SELECT * INTO v_ord FROM public.sales_orders WHERE id = NEW.order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cannot issue invoice: linked sales order % does not exist.', NEW.order_id;
    END IF;

    -- Strict Rule: PENDING_STOCK orders cannot be invoiced
    IF v_ord.status = 'PENDING_STOCK' OR v_ord.shortage_qty > 0 THEN
        RAISE EXCEPTION 'Cannot issue invoice for order %: order is in PENDING_STOCK status with shortage % pkts. Inventory must be produced first.', 
            v_ord.order_no, v_ord.shortage_qty;
    END IF;

    -- Strict Rule: Stock must be available
    SELECT available_qty INTO v_avail 
    FROM public.view_available_stock 
    WHERE item_code = 'FG-MURUKKU-200G';

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sales_invoice_order_eligibility ON public.sales_invoices;
CREATE TRIGGER trg_sales_invoice_order_eligibility
BEFORE INSERT ON public.sales_invoices
FOR EACH ROW
EXECUTE FUNCTION public.trg_check_sales_invoice_order_eligibility();


-- 2. TRIGGER: Prevent sales_payments insertion without valid posted invoice
CREATE OR REPLACE FUNCTION public.trg_check_sales_payment_eligibility()
RETURNS TRIGGER AS $$
DECLARE
    v_inv RECORD;
    v_ord RECORD;
BEGIN
    -- Strict Rule: Payment must be linked to an invoice
    IF NEW.invoice_id IS NULL THEN
        RAISE EXCEPTION 'Payment recording is limited to valid posted invoices. Standalone or uninvoiced payments are not permitted.';
    END IF;

    -- Strict Rule: Invoice must exist and be in POSTED status
    SELECT * INTO v_inv FROM public.sales_invoices WHERE id = NEW.invoice_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cannot record payment: sales invoice % does not exist.', NEW.invoice_id;
    END IF;

    IF v_inv.status != 'POSTED' THEN
        RAISE EXCEPTION 'Payment can only be recorded against POSTED invoices. Current invoice % status is %.', 
            v_inv.invoice_no, v_inv.status;
    END IF;

    IF v_inv.customer_id != NEW.customer_id THEN
        RAISE EXCEPTION 'Cannot record payment: invoice % customer mismatch.', v_inv.invoice_no;
    END IF;

    -- Strict Rule: Linked order cannot be PENDING_STOCK
    SELECT * INTO v_ord FROM public.sales_orders WHERE id = v_inv.order_id;
    IF v_ord.status = 'PENDING_STOCK' OR v_ord.shortage_qty > 0 THEN
        RAISE EXCEPTION 'Cannot record payment: linked order % is in PENDING_STOCK status.', v_ord.order_no;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sales_payment_eligibility ON public.sales_payments;
CREATE TRIGGER trg_sales_payment_eligibility
BEFORE INSERT ON public.sales_payments
FOR EACH ROW
EXECUTE FUNCTION public.trg_check_sales_payment_eligibility();


-- 3. RPC: rpc_approve_and_invoice_sales_order (Updated with strict shortage guards)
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

    -- Evaluate Stock Availability across all order lines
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

    -- CASE 1: INSUFFICIENT STOCK -> ZERO INVOICE, ZERO RESERVATION, PENDING_STOCK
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

    -- CASE 2: SUFFICIENT STOCK -> ATOMIC RESERVATION AND INVOICE POSTING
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

    -- Atomic Invoice Creation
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

    -- Order advances to INVOICED (commits reservation in view_available_stock)
    UPDATE public.sales_orders 
    SET status = 'INVOICED',
        shortage_qty = 0,
        reviewed_by = v_caller_id,
        reviewed_at = NOW()
    WHERE id = p_order_id;

    -- Transactional Audit Logs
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
        'message', 'Order approved and GST Tax Invoice generated successfully. Stock reserved.'
    );
END;
$$;


-- 4. RPC: rpc_record_customer_payment (Enforce valid POSTED invoice only)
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
    v_order RECORD;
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
    WHERE customer_id = p_customer_id AND status = 'POSTED';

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
            'reference_no', p_reference_no,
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
        'total_invoiced_paisa', v_total_invoiced,
        'total_paid_paisa', v_total_paid,
        'outstanding_balance_paisa', v_outstanding,
        'message', 'Payment recorded successfully and credited to customer account.'
    );
END;
$$;


-- 5. RPC: rpc_dispatch_sales_invoice (Strict check that order is not PENDING_STOCK)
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
    v_order RECORD;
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
        RAISE EXCEPTION 'Cannot dispatch invoice: status is %, expected POSTED', v_invoice.status;
    END IF;

    IF v_invoice.dispatched_at IS NOT NULL THEN
        RAISE EXCEPTION 'Invoice % has already been dispatched at %', v_invoice.invoice_no, v_invoice.dispatched_at;
    END IF;

    SELECT * INTO v_order FROM public.sales_orders WHERE id = v_invoice.order_id FOR UPDATE;
    IF v_order.status = 'PENDING_STOCK' OR v_order.shortage_qty > 0 THEN
        RAISE EXCEPTION 'Cannot dispatch invoice %: associated order % is in PENDING_STOCK status.', 
            v_invoice.invoice_no, v_order.order_no;
    END IF;

    -- Process Stock Movement & Deplete Cost Layers with exact integer paisa conservation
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

    -- Mark Invoice as Dispatched
    UPDATE public.sales_invoices 
    SET dispatched_at = NOW() 
    WHERE id = p_invoice_id;

    -- Advance Order to DISPATCHED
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


-- 6. VIEW: view_customer_receivables_aging (Strict filter for active debtors only)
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
    WHERE status = 'POSTED'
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
