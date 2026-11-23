-- Migration: 20240401000003_rls_policies.sql
-- Description: Comprehensive Row Level Security (RLS) for Headers and Detail Tables
-- Author: Engineering Team

-- Enable RLS across all tables
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unit_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_of_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bom_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opening_stock_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_run_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goods_return_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_cost_layers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_run_cost_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_audit_logs ENABLE ROW LEVEL SECURITY;

-- 1. USER PROFILES
CREATE POLICY "profiles_read_all_authenticated" ON public.user_profiles
    FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "profiles_update_self_or_admin" ON public.user_profiles
    FOR UPDATE TO authenticated
    USING (id = auth.uid() OR public.current_user_role() = 'admin');

-- 2. MASTER DATA (Items, BOM, Customers, Vendors, Unit Conversions)
-- Read: Accessible to all authenticated users
CREATE POLICY "masters_read_all" ON public.items
    FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "masters_read_conversions" ON public.unit_conversions
    FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "masters_read_customers" ON public.customers
    FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "masters_read_vendors" ON public.vendors
    FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "masters_read_bom" ON public.bill_of_materials
    FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "masters_read_bom_items" ON public.bom_items
    FOR SELECT TO authenticated USING (TRUE);

-- Write: Restricted to admin
CREATE POLICY "masters_admin_write_items" ON public.items
    FOR ALL TO authenticated USING (public.current_user_role() = 'admin');
CREATE POLICY "masters_admin_write_conversions" ON public.unit_conversions
    FOR ALL TO authenticated USING (public.current_user_role() = 'admin');
CREATE POLICY "masters_admin_write_customers" ON public.customers
    FOR ALL TO authenticated USING (public.current_user_role() = 'admin');
CREATE POLICY "masters_admin_write_vendors" ON public.vendors
    FOR ALL TO authenticated USING (public.current_user_role() = 'admin');
CREATE POLICY "masters_admin_write_bom" ON public.bill_of_materials
    FOR ALL TO authenticated USING (public.current_user_role() = 'admin');
CREATE POLICY "masters_admin_write_bom_items" ON public.bom_items
    FOR ALL TO authenticated USING (public.current_user_role() = 'admin');

-- 3. SALES ORDERS (Header & Detail)
-- Salesmen only see their own orders; Admin, Accountant, Owner, and Production see all
CREATE POLICY "sales_orders_select" ON public.sales_orders
    FOR SELECT TO authenticated
    USING (
        (public.current_user_role() = 'salesman' AND salesman_id = auth.uid())
        OR public.current_user_role() IN ('admin', 'accountant', 'owner', 'production')
    );

CREATE POLICY "sales_order_items_select" ON public.sales_order_items
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.sales_orders so
            WHERE so.id = sales_order_items.sales_order_id
              AND (
                (public.current_user_role() = 'salesman' AND so.salesman_id = auth.uid())
                OR public.current_user_role() IN ('admin', 'accountant', 'owner', 'production')
              )
        )
    );

-- Salesmen can insert their own orders in 'SUBMITTED' status
CREATE POLICY "sales_orders_insert_salesman" ON public.sales_orders
    FOR INSERT TO authenticated
    WITH CHECK (
        (public.current_user_role() = 'salesman' AND salesman_id = auth.uid() AND status = 'SUBMITTED')
        OR public.current_user_role() = 'admin'
    );

CREATE POLICY "sales_order_items_insert_salesman" ON public.sales_order_items
    FOR INSERT TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.sales_orders so
            WHERE so.id = sales_order_items.sales_order_id
              AND (
                (public.current_user_role() = 'salesman' AND so.salesman_id = auth.uid() AND so.status = 'SUBMITTED')
                OR public.current_user_role() = 'admin'
              )
        )
    );

-- Order modifications: Admin only
CREATE POLICY "sales_orders_update_admin" ON public.sales_orders
    FOR UPDATE TO authenticated
    USING (public.current_user_role() = 'admin');

-- 4. SALES INVOICES (Header & Detail)
CREATE POLICY "sales_invoices_select" ON public.sales_invoices
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'salesman'));

CREATE POLICY "sales_invoice_items_select" ON public.sales_invoice_items
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'salesman'));

CREATE POLICY "sales_invoices_admin_all" ON public.sales_invoices
    FOR ALL TO authenticated
    USING (public.current_user_role() = 'admin');

CREATE POLICY "sales_invoice_items_admin_all" ON public.sales_invoice_items
    FOR ALL TO authenticated
    USING (public.current_user_role() = 'admin');

-- 5. PRODUCTION RUNS (Header & Detail)
CREATE POLICY "production_runs_select" ON public.production_runs
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'production', 'accountant', 'owner'));

CREATE POLICY "production_run_items_select" ON public.production_run_items
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'production', 'accountant', 'owner'));

CREATE POLICY "production_runs_insert_supervisor" ON public.production_runs
    FOR INSERT TO authenticated
    WITH CHECK (public.current_user_role() IN ('admin', 'production'));

CREATE POLICY "production_run_items_insert_supervisor" ON public.production_run_items
    FOR INSERT TO authenticated
    WITH CHECK (public.current_user_role() IN ('admin', 'production'));

-- 6. PURCHASES (Header & Detail)
CREATE POLICY "purchases_select" ON public.purchase_invoices
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner'));

CREATE POLICY "purchase_items_select" ON public.purchase_invoice_items
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner'));

CREATE POLICY "purchases_admin_all" ON public.purchase_invoices
    FOR ALL TO authenticated
    USING (public.current_user_role() = 'admin');

CREATE POLICY "purchase_items_admin_all" ON public.purchase_invoice_items
    FOR ALL TO authenticated
    USING (public.current_user_role() = 'admin');

-- 7. PAYMENTS & ADJUSTMENTS
CREATE POLICY "payments_select" ON public.sales_payments
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'salesman'));

CREATE POLICY "payments_admin_write" ON public.sales_payments
    FOR ALL TO authenticated
    USING (public.current_user_role() = 'admin');

CREATE POLICY "returns_select" ON public.goods_return_receipts
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'production'));

CREATE POLICY "adjustments_select" ON public.stock_adjustments
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner'));

CREATE POLICY "opening_vouchers_select" ON public.opening_stock_vouchers
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner'));

-- 8. INVENTORY LEDGER & FIFO COST LAYERS
-- Strict Read Access: Authorized roles can view ledger movements and cost layers
CREATE POLICY "ledger_select" ON public.inventory_ledger
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'production'));

CREATE POLICY "cost_layers_select" ON public.inventory_cost_layers
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'production'));

CREATE POLICY "cost_allocations_select" ON public.production_run_cost_allocations
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('admin', 'accountant', 'owner', 'production'));

-- IMPORTANT: NO DIRECT INSERT, UPDATE, OR DELETE POLICY EXISTS FOR inventory_ledger OR inventory_cost_layers.
-- All mutations must occur via trusted SECURITY DEFINER stored procedures or seed scripts.
