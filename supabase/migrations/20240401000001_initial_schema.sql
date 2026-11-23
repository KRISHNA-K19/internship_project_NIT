-- Migration: 20240401000001_initial_schema.sql
-- Description: Core Schema for Food Manufacturing Order-to-Audit System
-- Author: Engineering Team

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Custom Enums
CREATE TYPE app_role AS ENUM ('salesman', 'admin', 'production', 'accountant', 'owner');
CREATE TYPE item_category AS ENUM ('RAW_MATERIAL', 'PACKAGING', 'FINISHED_GOOD');
CREATE TYPE unit_type AS ENUM ('KG', 'LITRE', 'PIECE', 'PACKET');
CREATE TYPE movement_type AS ENUM (
    'OPENING_BALANCE',
    'PURCHASE_RECEIPT',
    'PRODUCTION_ISSUE',
    'PRODUCTION_YIELD',
    'PACKAGING_CONSUMPTION',
    'DAMAGE_WASTAGE',
    'DISPATCH_OUTWARD',
    'SALES_RETURN_RECEIPT',
    'STOCK_ADJUSTMENT'
);
CREATE TYPE order_status AS ENUM ('SUBMITTED', 'APPROVED', 'PENDING_STOCK', 'INVOICED', 'DISPATCHED', 'CANCELLED', 'REJECTED');
CREATE TYPE invoice_status AS ENUM ('POSTED', 'CANCELLED');
CREATE TYPE payment_mode AS ENUM ('CASH', 'UPI', 'NEFT', 'CHEQUE');

-- 1. USER PROFILES (Linked to auth.users)
CREATE TABLE public.user_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL UNIQUE,
    full_name VARCHAR(255) NOT NULL,
    role app_role NOT NULL,
    phone VARCHAR(20),
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 2. ITEMS (Masters for raw, packaging, and finished goods)
CREATE TABLE public.items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    category item_category NOT NULL,
    canonical_unit unit_type NOT NULL,
    hsn_code VARCHAR(10) NOT NULL,
    gst_rate_percent NUMERIC(5,2) DEFAULT 5.00 NOT NULL,
    selling_price_paisa BIGINT NULL,
    reorder_level NUMERIC(12,4) DEFAULT 0 NOT NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 3. UNIT CONVERSIONS
CREATE TABLE public.unit_conversions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID REFERENCES public.items(id) ON DELETE CASCADE NULL,
    from_unit unit_type NOT NULL,
    to_unit unit_type NOT NULL,
    factor NUMERIC(12,6) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 4. CUSTOMERS
CREATE TABLE public.customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    customer_type VARCHAR(20) NOT NULL,
    gstin VARCHAR(15),
    state_code VARCHAR(2) NOT NULL DEFAULT '33',
    address TEXT,
    phone VARCHAR(20),
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 5. VENDORS
CREATE TABLE public.vendors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    gstin VARCHAR(15),
    state_code VARCHAR(2) NOT NULL DEFAULT '33',
    phone VARCHAR(20),
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 6. BILL OF MATERIALS (BOM Header)
CREATE TABLE public.bill_of_materials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    finished_good_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
    batch_name VARCHAR(100) NOT NULL,
    expected_output_qty NUMERIC(12,4) NOT NULL,
    expected_output_unit unit_type NOT NULL,
    tolerance_percent NUMERIC(5,2) DEFAULT 3.00 NOT NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 7. BOM ITEMS (BOM Detail)
CREATE TABLE public.bom_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bom_id UUID NOT NULL REFERENCES public.bill_of_materials(id) ON DELETE CASCADE,
    component_item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
    standard_qty NUMERIC(12,4) NOT NULL,
    unit unit_type NOT NULL
);

-- 8. OPENING STOCK VOUCHERS (Source document for initial inventory)
CREATE TABLE public.opening_stock_vouchers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voucher_no VARCHAR(50) UNIQUE NOT NULL,
    voucher_date DATE NOT NULL,
    approved_by UUID NOT NULL REFERENCES public.user_profiles(id),
    remarks TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 9. PURCHASE INVOICES (Header)
CREATE TABLE public.purchase_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id UUID NOT NULL REFERENCES public.vendors(id),
    vendor_invoice_no VARCHAR(100) NOT NULL,
    invoice_date DATE NOT NULL,
    taxable_amount_paisa BIGINT NOT NULL,
    gst_amount_paisa BIGINT NOT NULL,
    total_amount_paisa BIGINT NOT NULL,
    status VARCHAR(20) DEFAULT 'POSTED' NOT NULL,
    created_by UUID NOT NULL REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 10. PURCHASE INVOICE ITEMS (Detail)
CREATE TABLE public.purchase_invoice_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_invoice_id UUID NOT NULL REFERENCES public.purchase_invoices(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES public.items(id),
    quantity NUMERIC(12,4) NOT NULL,
    unit unit_type NOT NULL,
    rate_paisa BIGINT NOT NULL,
    taxable_amount_paisa BIGINT NOT NULL,
    gst_rate_percent NUMERIC(5,2) NOT NULL,
    gst_amount_paisa BIGINT NOT NULL,
    total_amount_paisa BIGINT NOT NULL
);

-- 11. PRODUCTION RUNS (Header)
CREATE TABLE public.production_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_no VARCHAR(50) UNIQUE NOT NULL,
    bom_id UUID NOT NULL REFERENCES public.bill_of_materials(id),
    run_date DATE NOT NULL,
    expected_output_qty NUMERIC(12,4) NOT NULL,
    actual_output_qty NUMERIC(12,4) NOT NULL,
    yield_variance_percent NUMERIC(6,2) NOT NULL,
    is_yield_flagged BOOLEAN DEFAULT FALSE NOT NULL,
    labour_cost_paisa BIGINT DEFAULT 0 NOT NULL,
    power_fuel_cost_paisa BIGINT DEFAULT 0 NOT NULL,
    material_cost_paisa BIGINT DEFAULT 0 NOT NULL,
    total_run_cost_paisa BIGINT DEFAULT 0 NOT NULL,
    cost_per_packet_paisa BIGINT DEFAULT 0 NOT NULL,
    status VARCHAR(20) DEFAULT 'COMPLETED' NOT NULL,
    created_by UUID NOT NULL REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 12. PRODUCTION RUN ITEMS (Detail)
CREATE TABLE public.production_run_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    production_run_id UUID NOT NULL REFERENCES public.production_runs(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES public.items(id),
    item_role VARCHAR(20) NOT NULL,
    standard_qty NUMERIC(12,4) NOT NULL,
    actual_qty NUMERIC(12,4) NOT NULL,
    good_qty NUMERIC(12,4) DEFAULT 0 NOT NULL,
    damaged_qty NUMERIC(12,4) DEFAULT 0 NOT NULL,
    unit unit_type NOT NULL,
    variance_percent NUMERIC(6,2) NOT NULL,
    is_variance_flagged BOOLEAN DEFAULT FALSE NOT NULL
);

-- 13. SALES ORDERS (Header)
CREATE TABLE public.sales_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_no VARCHAR(50) UNIQUE NOT NULL,
    idempotency_key UUID UNIQUE NOT NULL,
    customer_id UUID NOT NULL REFERENCES public.customers(id),
    salesman_id UUID NOT NULL REFERENCES public.user_profiles(id),
    order_date DATE NOT NULL DEFAULT CURRENT_DATE,
    status order_status DEFAULT 'SUBMITTED' NOT NULL,
    shortage_qty NUMERIC(12,4) DEFAULT 0 NOT NULL,
    total_taxable_paisa BIGINT DEFAULT 0 NOT NULL,
    total_tax_paisa BIGINT DEFAULT 0 NOT NULL,
    grand_total_paisa BIGINT DEFAULT 0 NOT NULL,
    reviewed_by UUID REFERENCES public.user_profiles(id),
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 14. SALES ORDER ITEMS (Detail)
CREATE TABLE public.sales_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sales_order_id UUID NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES public.items(id),
    quantity NUMERIC(12,4) NOT NULL,
    unit unit_type NOT NULL,
    unit_price_paisa BIGINT NOT NULL,
    subtotal_paisa BIGINT NOT NULL
);

-- 15. SALES INVOICES (Header)
CREATE TABLE public.sales_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_no VARCHAR(50) UNIQUE NOT NULL,
    order_id UUID NOT NULL REFERENCES public.sales_orders(id),
    customer_id UUID NOT NULL REFERENCES public.customers(id),
    invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
    place_of_supply_state_code VARCHAR(2) NOT NULL,
    is_inter_state BOOLEAN NOT NULL,
    taxable_amount_paisa BIGINT NOT NULL,
    cgst_rate_percent NUMERIC(5,2) DEFAULT 0 NOT NULL,
    cgst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    sgst_rate_percent NUMERIC(5,2) DEFAULT 0 NOT NULL,
    sgst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    igst_rate_percent NUMERIC(5,2) DEFAULT 0 NOT NULL,
    igst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    total_amount_paisa BIGINT NOT NULL,
    status invoice_status DEFAULT 'POSTED' NOT NULL,
    dispatched_at TIMESTAMPTZ,
    cancellation_reason TEXT,
    cancelled_by UUID REFERENCES public.user_profiles(id),
    cancelled_at TIMESTAMPTZ,
    created_by UUID NOT NULL REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 16. SALES INVOICE ITEMS (Detail)
CREATE TABLE public.sales_invoice_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sales_invoice_id UUID NOT NULL REFERENCES public.sales_invoices(id) ON DELETE RESTRICT,
    item_id UUID NOT NULL REFERENCES public.items(id),
    hsn_code VARCHAR(10) NOT NULL,
    quantity NUMERIC(12,4) NOT NULL,
    unit unit_type NOT NULL,
    unit_price_paisa BIGINT NOT NULL,
    taxable_amount_paisa BIGINT NOT NULL,
    cgst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    sgst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    igst_amount_paisa BIGINT DEFAULT 0 NOT NULL,
    total_amount_paisa BIGINT NOT NULL
);

-- 17. GOODS RETURN RECEIPTS (Header for physical returns)
CREATE TABLE public.goods_return_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_no VARCHAR(50) UNIQUE NOT NULL,
    invoice_id UUID NOT NULL REFERENCES public.sales_invoices(id),
    return_date DATE NOT NULL DEFAULT CURRENT_DATE,
    inspected_by UUID NOT NULL REFERENCES public.user_profiles(id),
    condition VARCHAR(30) NOT NULL,
    remarks TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 18. STOCK ADJUSTMENTS (Header for formal corrections)
CREATE TABLE public.stock_adjustments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    adjustment_no VARCHAR(50) UNIQUE NOT NULL,
    reason TEXT NOT NULL,
    approved_by UUID NOT NULL REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 19. SALES PAYMENTS (Customer collections)
CREATE TABLE public.sales_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id),
    invoice_id UUID REFERENCES public.sales_invoices(id),
    payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
    amount_paisa BIGINT NOT NULL,
    payment_mode payment_mode NOT NULL,
    reference_no VARCHAR(100),
    created_by UUID NOT NULL REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 20. INVENTORY LEDGER (Immutable stock movement ledger)
CREATE TABLE public.inventory_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID NOT NULL REFERENCES public.items(id),
    movement_type movement_type NOT NULL,
    quantity_delta NUMERIC(12,4) NOT NULL,
    unit unit_type NOT NULL,
    unit_cost_paisa BIGINT NOT NULL DEFAULT 0,
    total_cost_paisa BIGINT NOT NULL DEFAULT 0,
    -- Explicit source document foreign keys
    opening_stock_voucher_id UUID REFERENCES public.opening_stock_vouchers(id),
    purchase_invoice_id UUID REFERENCES public.purchase_invoices(id),
    production_run_id UUID REFERENCES public.production_runs(id),
    sales_invoice_id UUID REFERENCES public.sales_invoices(id),
    goods_return_receipt_id UUID REFERENCES public.goods_return_receipts(id),
    stock_adjustment_id UUID REFERENCES public.stock_adjustments(id),
    remarks TEXT,
    created_by UUID NOT NULL REFERENCES public.user_profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,

    -- Enforce that EXACTLY ONE source document foreign key is set
    CONSTRAINT chk_single_source_document CHECK (
        (CASE WHEN opening_stock_voucher_id IS NOT NULL THEN 1 ELSE 0 END +
         CASE WHEN purchase_invoice_id IS NOT NULL THEN 1 ELSE 0 END +
         CASE WHEN production_run_id IS NOT NULL THEN 1 ELSE 0 END +
         CASE WHEN sales_invoice_id IS NOT NULL THEN 1 ELSE 0 END +
         CASE WHEN goods_return_receipt_id IS NOT NULL THEN 1 ELSE 0 END +
         CASE WHEN stock_adjustment_id IS NOT NULL THEN 1 ELSE 0 END) = 1
    )
);

CREATE INDEX idx_ledger_item_date ON public.inventory_ledger (item_id, created_at);

-- 21. INVENTORY COST LAYERS (FIFO Valuation Tracking)
CREATE TABLE public.inventory_cost_layers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID NOT NULL REFERENCES public.items(id),
    source_ledger_id UUID NOT NULL REFERENCES public.inventory_ledger(id),
    initial_qty NUMERIC(12,4) NOT NULL,
    remaining_qty NUMERIC(12,4) NOT NULL,
    unit unit_type NOT NULL,
    unit_cost_paisa BIGINT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_cost_layers_open ON public.inventory_cost_layers (item_id, created_at) WHERE remaining_qty > 0;

-- 22. PRODUCTION RUN COST ALLOCATIONS (Run FIFO consumption detail)
CREATE TABLE public.production_run_cost_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    production_run_id UUID NOT NULL REFERENCES public.production_runs(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES public.items(id),
    cost_layer_id UUID NOT NULL REFERENCES public.inventory_cost_layers(id) ON DELETE RESTRICT,
    quantity_consumed NUMERIC(12,4) NOT NULL,
    unit unit_type NOT NULL,
    unit_cost_paisa BIGINT NOT NULL,
    allocated_cost_paisa BIGINT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 23. DOCUMENT AUDIT LOGS
CREATE TABLE public.document_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    table_name VARCHAR(50) NOT NULL,
    record_id UUID NOT NULL,
    action VARCHAR(20) NOT NULL,
    old_data JSONB,
    new_data JSONB,
    performed_by UUID NOT NULL REFERENCES public.user_profiles(id),
    performed_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);
