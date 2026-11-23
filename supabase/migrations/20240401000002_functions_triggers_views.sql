-- Migration: 20240401000002_functions_triggers_views.sql
-- Description: Triggers, Immutable Ledger Enforcement, Views, and Atomic Stored Procedures
-- Author: Engineering Team

-- 1. IMMUTABLE LEDGER TRIGGER
CREATE OR REPLACE FUNCTION public.prevent_ledger_mutation() 
RETURNS TRIGGER 
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    RAISE EXCEPTION 'inventory_ledger is an immutable stock movement ledger. UPDATE and DELETE operations are forbidden.';
END;
$$;

CREATE TRIGGER trg_protect_inventory_ledger
BEFORE UPDATE OR DELETE ON public.inventory_ledger
FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_mutation();

-- 2. SECURE ROLE LOOKUP HELPER
CREATE OR REPLACE FUNCTION public.current_user_role() 
RETURNS app_role 
LANGUAGE sql 
STABLE 
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT role FROM public.user_profiles 
    WHERE id = auth.uid() AND is_active = TRUE;
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;

-- 3. CURRENT STOCK BALANCES VIEW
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
        SUM(remaining_qty * unit_cost_paisa) AS total_valuation_paisa
    FROM public.inventory_cost_layers
    WHERE remaining_qty > 0
    GROUP BY item_id
) layer_val ON layer_val.item_id = i.id
GROUP BY i.id, i.code, i.name, i.category, i.canonical_unit, layer_val.total_valuation_paisa;

-- 4. AVAILABLE STOCK VIEW (Accounts for Reservations)
CREATE OR REPLACE VIEW public.view_available_stock AS
SELECT 
    b.item_id,
    b.item_code,
    b.item_name,
    b.category,
    b.canonical_unit,
    b.on_hand_qty,
    COALESCE(r.reserved_qty, 0) AS reserved_qty,
    (b.on_hand_qty - COALESCE(r.reserved_qty, 0)) AS available_qty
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

-- 5. STOCK LEDGER AUDIT VIEW (Times in Asia/Kolkata)
CREATE OR REPLACE VIEW public.view_stock_ledger_ist AS
SELECT 
    l.id AS movement_id,
    l.created_at AT TIME ZONE 'Asia/Kolkata' AS timestamp_ist,
    i.code AS item_code,
    i.name AS item_name,
    l.movement_type,
    l.quantity_delta,
    l.unit,
    l.unit_cost_paisa,
    l.total_cost_paisa,
    CASE 
        WHEN l.opening_stock_voucher_id IS NOT NULL THEN 'OPENING_STOCK'
        WHEN l.purchase_invoice_id IS NOT NULL THEN 'PURCHASE'
        WHEN l.production_run_id IS NOT NULL THEN 'PRODUCTION'
        WHEN l.sales_invoice_id IS NOT NULL THEN 'DISPATCH'
        WHEN l.goods_return_receipt_id IS NOT NULL THEN 'RETURN'
        WHEN l.stock_adjustment_id IS NOT NULL THEN 'ADJUSTMENT'
    END AS source_type,
    COALESCE(
        ob.voucher_no,
        pi.vendor_invoice_no,
        pr.run_no,
        si.invoice_no,
        gr.receipt_no,
        sa.adjustment_no
    ) AS source_reference,
    up.full_name AS created_by_name,
    l.remarks
FROM public.inventory_ledger l
JOIN public.items i ON i.id = l.item_id
JOIN public.user_profiles up ON up.id = l.created_by
LEFT JOIN public.opening_stock_vouchers ob ON ob.id = l.opening_stock_voucher_id
LEFT JOIN public.purchase_invoices pi ON pi.id = l.purchase_invoice_id
LEFT JOIN public.production_runs pr ON pr.id = l.production_run_id
LEFT JOIN public.sales_invoices si ON si.id = l.sales_invoice_id
LEFT JOIN public.goods_return_receipts gr ON gr.id = l.goods_return_receipt_id
LEFT JOIN public.stock_adjustments sa ON sa.id = l.stock_adjustment_id;

-- 6. ATOMIC PROCEDURE: APPROVE SALES ORDER WITH ROW-LOCKING
CREATE OR REPLACE FUNCTION public.rpc_approve_sales_order(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_role app_role;
    v_order RECORD;
    v_item RECORD;
    v_available_qty NUMERIC(12,4);
    v_has_shortage BOOLEAN := FALSE;
    v_shortage_qty NUMERIC(12,4) := 0;
BEGIN
    v_caller_id := auth.uid();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT role INTO v_caller_role FROM public.user_profiles WHERE id = v_caller_id AND is_active = TRUE;
    IF v_caller_role NOT IN ('admin') THEN
        RAISE EXCEPTION 'Access denied: Only administrators can approve orders.';
    END IF;

    -- Fetch order
    SELECT * INTO v_order FROM public.sales_orders WHERE id = p_order_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order not found.';
    END IF;

    IF v_order.status NOT IN ('SUBMITTED', 'PENDING_STOCK') THEN
        RAISE EXCEPTION 'Order cannot be approved from status %', v_order.status;
    END IF;

    -- Check availability for each line item with row-level lock on items
    FOR v_item IN 
        SELECT soi.item_id, soi.quantity, i.code AS item_code 
        FROM public.sales_order_items soi
        JOIN public.items i ON i.id = soi.item_id
        WHERE soi.sales_order_id = p_order_id
    LOOP
        -- Acquire row lock to serialize concurrent approvals
        PERFORM id FROM public.items WHERE id = v_item.item_id FOR UPDATE;

        SELECT available_qty INTO v_available_qty 
        FROM public.view_available_stock 
        WHERE item_id = v_item.item_id;

        IF COALESCE(v_available_qty, 0) < v_item.quantity THEN
            v_has_shortage := TRUE;
            v_shortage_qty := v_item.quantity - COALESCE(v_available_qty, 0);
            EXIT; -- Shortage detected on this item
        END IF;
    END LOOP;

    IF v_has_shortage THEN
        -- Safely record PENDING_STOCK without reserving inventory
        UPDATE public.sales_orders 
        SET status = 'PENDING_STOCK',
            shortage_qty = v_shortage_qty,
            reviewed_by = v_caller_id,
            reviewed_at = NOW()
        WHERE id = p_order_id;

        RETURN jsonb_build_object(
            'success', FALSE,
            'status', 'PENDING_STOCK',
            'shortage_qty', v_shortage_qty,
            'message', 'Insufficient stock to fulfill order. Marked as PENDING_STOCK.'
        );
    ELSE
        -- Approve and commit reservation
        UPDATE public.sales_orders 
        SET status = 'APPROVED',
            shortage_qty = 0,
            reviewed_by = v_caller_id,
            reviewed_at = NOW()
        WHERE id = p_order_id;

        RETURN jsonb_build_object(
            'success', TRUE,
            'status', 'APPROVED',
            'shortage_qty', 0,
            'message', 'Order approved and stock reserved.'
        );
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_approve_sales_order(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_approve_sales_order(UUID) TO authenticated, service_role;
