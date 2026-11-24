-- Seed: supabase/seed.sql
-- Description: Benchmark Master Data, Opening Stock Voucher, Ledger Entries & Initial FIFO Cost Layers
-- Author: Engineering Team

-- Clean up any existing data in correct dependency order
DELETE FROM public.credit_note_items;
DELETE FROM public.credit_notes;
DELETE FROM public.sales_invoice_cost_allocations;
DELETE FROM public.sales_payments;
DELETE FROM public.production_run_cost_allocations;
DELETE FROM public.inventory_cost_layers;
DELETE FROM public.inventory_ledger;
DELETE FROM public.sales_invoice_items;
DELETE FROM public.sales_invoices;
DELETE FROM public.sales_order_items;
DELETE FROM public.sales_orders;
DELETE FROM public.production_run_items;
DELETE FROM public.production_runs;
DELETE FROM public.purchase_invoice_items;
DELETE FROM public.purchase_invoices;
DELETE FROM public.goods_return_receipts;
DELETE FROM public.stock_adjustments;
DELETE FROM public.opening_stock_vouchers;
DELETE FROM public.bom_items;
DELETE FROM public.bill_of_materials;
DELETE FROM public.unit_conversions;
DELETE FROM public.customers;
DELETE FROM public.vendors;
DELETE FROM public.items;
DELETE FROM public.user_profiles;

-- 1. TEST USERS (Linked to auth.users)
-- Standard test users for local development:
-- Password for all test users is: 'Password123!'
INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, phone_change, reauthentication_token
) VALUES
('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Factory Admin"}', false, NOW(), NOW(), '', '', '', '', '', ''),
('a0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'salesman_a@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Salesman A (Tamil Nadu)"}', false, NOW(), NOW(), '', '', '', '', '', ''),
('a0000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'salesman_b@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Salesman B (Karnataka)"}', false, NOW(), NOW(), '', '', '', '', '', ''),
('a0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'supervisor@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Production Supervisor"}', false, NOW(), NOW(), '', '', '', '', '', ''),
('a0000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'accountant@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Auditor & Accountant"}', false, NOW(), NOW(), '', '', '', '', '', ''),
('a0000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Managing Director (Owner)"}', false, NOW(), NOW(), '', '', '', '', '', '')
ON CONFLICT (id) DO UPDATE SET 
    encrypted_password = crypt('Password123!', gen_salt('bf')),
    email_confirmed_at = NOW(),
    confirmation_token = '',
    recovery_token = '',
    email_change_token_new = '',
    email_change = '',
    phone_change = '',
    reauthentication_token = '',
    updated_at = NOW();

-- Insert corresponding GoTrue email identities
INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
SELECT 
    id, 
    id, 
    jsonb_build_object('sub', id::text, 'email', email), 
    'email', 
    id::text, 
    NOW(), 
    NOW(), 
    NOW()
FROM auth.users
ON CONFLICT (provider_id, provider) DO UPDATE SET updated_at = NOW();

-- User Profiles
INSERT INTO public.user_profiles (id, email, full_name, role, phone) VALUES
('a0000000-0000-0000-0000-000000000001', 'admin@vibevault.local', 'Factory Admin', 'admin', '+919876543210'),
('a0000000-0000-0000-0000-000000000002', 'salesman_a@vibevault.local', 'Salesman A (Tamil Nadu)', 'salesman', '+919876543211'),
('a0000000-0000-0000-0000-000000000003', 'salesman_b@vibevault.local', 'Salesman B (Karnataka)', 'salesman', '+919876543212'),
('a0000000-0000-0000-0000-000000000004', 'supervisor@vibevault.local', 'Production Supervisor', 'production', '+919876543213'),
('a0000000-0000-0000-0000-000000000005', 'accountant@vibevault.local', 'Auditor & Accountant', 'accountant', '+919876543214'),
('a0000000-0000-0000-0000-000000000006', 'owner@vibevault.local', 'Managing Director (Owner)', 'owner', '+919876543215')
ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role;

-- 2. MASTER ITEMS
INSERT INTO public.items (id, code, name, category, canonical_unit, hsn_code, gst_rate_percent, selling_price_paisa) VALUES
('b0000000-0000-0000-0000-000000000001', 'RM-FLOUR', 'Flour', 'RAW_MATERIAL', 'KG', '1101', 5.00, NULL),
('b0000000-0000-0000-0000-000000000002', 'RM-OIL', 'Cooking Oil', 'RAW_MATERIAL', 'LITRE', '1518', 5.00, NULL),
('b0000000-0000-0000-0000-000000000003', 'RM-SPICE', 'Salt and spice mix', 'RAW_MATERIAL', 'KG', '0910', 5.00, NULL),
('b0000000-0000-0000-0000-000000000004', 'PM-POUCH-200G', '200 g pouch', 'PACKAGING', 'PIECE', '3923', 5.00, NULL),
('b0000000-0000-0000-0000-000000000005', 'PM-CARTON', 'Carton (holds 20 packets)', 'PACKAGING', 'PIECE', '4819', 5.00, NULL),
('b0000000-0000-0000-0000-000000000006', 'FG-MURUKKU-200G', 'Murukku 200 g', 'FINISHED_GOOD', 'PACKET', '1905', 5.00, 5000);

-- 3. UNIT CONVERSIONS (Weight & Packaging conversions)
INSERT INTO public.unit_conversions (id, item_id, from_unit, to_unit, factor) VALUES
('c0000000-0000-0000-0000-000000000001', NULL, 'GRAM', 'KG', 0.001000),
('c0000000-0000-0000-0000-000000000002', NULL, 'KG', 'GRAM', 1000.000000),
('c0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000006', 'CARTON', 'PACKET', 20.000000),
('c0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000006', 'PACKET', 'CARTON', 0.050000),
('c0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000006', 'PIECE', 'PACKET', 20.000000);

-- 4. CUSTOMERS
INSERT INTO public.customers (id, name, customer_type, gstin, state_code, address, phone) VALUES
('d0000000-0000-0000-0000-000000000001', 'Retailer A', 'RETAILER', '33AAAAA1234A1Z5', '33', 'Trichy, Tamil Nadu', '+919443322110'),
('d0000000-0000-0000-0000-000000000002', 'Distributor B', 'DISTRIBUTOR', '29BBBBB5678B1Z2', '29', 'Bengaluru, Karnataka', '+919880011223');

-- 5. VENDORS
INSERT INTO public.vendors (id, name, gstin, state_code, phone) VALUES
('e0000000-0000-0000-0000-000000000001', 'Tamil Agro Mills', '33CCCCC9012C1Z8', '33', '+919442233445');

-- 6. BILL OF MATERIALS (Murukku 200 g: 1 batch = 200 packets)
INSERT INTO public.bill_of_materials (id, finished_good_id, batch_name, expected_output_qty, expected_output_unit, tolerance_percent) VALUES
('f0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000006', 'Murukku 200 g Standard Batch', 200.0000, 'PACKET', 3.00);

INSERT INTO public.bom_items (id, bom_id, component_item_id, standard_qty, unit) VALUES
('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 40.0000, 'KG'),     -- Flour 40 kg
('f1000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002', 10.0000, 'LITRE'),  -- Oil 10 L
('f1000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000003', 1.2000, 'KG'),     -- Spice 1.2 kg
('f1000000-0000-0000-0000-000000000004', 'f0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000004', 200.0000, 'PIECE'), -- Pouches 200 pcs
('f1000000-0000-0000-0000-000000000005', 'f0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000005', 10.0000, 'PIECE');  -- Cartons 10 pcs (20 pkts/carton)

-- 7. OPENING STOCK VOUCHER (Traceable Source Document)
INSERT INTO public.opening_stock_vouchers (id, voucher_no, voucher_date, approved_by, remarks) VALUES
('0b000000-0000-0000-0000-000000000001', 'OB-2024-04-01', '2024-04-01', 'a0000000-0000-0000-0000-000000000001', 'Benchmark opening stock take per section 5 master data');

-- 8. OPENING STOCK INVENTORY LEDGER ENTRIES
INSERT INTO public.inventory_ledger (
    id, item_id, movement_type, quantity_delta, unit, unit_cost_paisa, total_cost_paisa,
    opening_stock_voucher_id, created_by, remarks, created_at
) VALUES
('10000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'OPENING_BALANCE', 100.0000, 'KG', 4200, 420000, '0b000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Opening Flour Stock', '2024-04-01 00:00:00+05:30'),
('10000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', 'OPENING_BALANCE', 30.0000, 'LITRE', 14000, 420000, '0b000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Opening Cooking Oil Stock', '2024-04-01 00:00:00+05:30'),
('10000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000003', 'OPENING_BALANCE', 5.0000, 'KG', 20000, 100000, '0b000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Opening Spice Mix Stock', '2024-04-01 00:00:00+05:30'),
('10000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000004', 'OPENING_BALANCE', 500.0000, 'PIECE', 250, 125000, '0b000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Opening 200g Pouch Stock', '2024-04-01 00:00:00+05:30'),
('10000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000005', 'OPENING_BALANCE', 30.0000, 'PIECE', 1500, 45000, '0b000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Opening Carton Stock', '2024-04-01 00:00:00+05:30'),
('10000000-0000-0000-0000-000000000006', 'b0000000-0000-0000-0000-000000000006', 'OPENING_BALANCE', 50.0000, 'PACKET', 0, 0, '0b000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Opening Murukku 200g Finished Goods', '2024-04-01 00:00:00+05:30');

-- 9. INITIAL FIFO COST LAYERS
-- Linked directly to the opening stock inventory ledger entries
INSERT INTO public.inventory_cost_layers (
    id, item_id, source_ledger_id, initial_qty, remaining_qty, unit, unit_cost_paisa, total_cost_paisa, remaining_cost_paisa, created_at
) VALUES
('20000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 100.0000, 100.0000, 'KG', 4200, 420000, 420000, '2024-04-01 00:00:00+05:30'),
('20000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 30.0000, 30.0000, 'LITRE', 14000, 420000, 420000, '2024-04-01 00:00:00+05:30'),
('20000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', 5.0000, 5.0000, 'KG', 20000, 100000, 100000, '2024-04-01 00:00:00+05:30'),
('20000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000004', 500.0000, 500.0000, 'PIECE', 250, 125000, 125000, '2024-04-01 00:00:00+05:30'),
('20000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000005', 30.0000, 30.0000, 'PIECE', 1500, 45000, 45000, '2024-04-01 00:00:00+05:30'),
('20000000-0000-0000-0000-000000000006', 'b0000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000006', 50.0000, 50.0000, 'PACKET', 0, 0, 0, '2024-04-01 00:00:00+05:30');
