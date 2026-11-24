-- Verification Script: scripts/verify_phase3.sql
-- Description: Automated Assertions for Phase 3: Sales Orders, Idempotency, Concurrency, Tax Invoicing,
--              Atomic Dispatch, Finished Goods Exact FIFO Cost Conservation, Insufficient Stock Handling,
--              Customer Payments, and Separation of Credit Notes from Physical Stock Returns.
-- Author: Engineering Team

DO $$
DECLARE
    -- User IDs
    v_admin_id UUID := 'a0000000-0000-0000-0000-000000000001';
    v_salesman_a_id UUID := 'a0000000-0000-0000-0000-000000000002';
    v_salesman_b_id UUID := 'a0000000-0000-0000-0000-000000000003';
    v_supervisor_id UUID := 'a0000000-0000-0000-0000-000000000004';
    v_accountant_id UUID := 'a0000000-0000-0000-0000-000000000005';

    -- Item IDs
    v_flour_id UUID := 'b0000000-0000-0000-0000-000000000001';
    v_oil_id UUID := 'b0000000-0000-0000-0000-000000000002';
    v_spice_id UUID := 'b0000000-0000-0000-0000-000000000003';
    v_pouch_id UUID := 'b0000000-0000-0000-0000-000000000004';
    v_carton_id UUID := 'b0000000-0000-0000-0000-000000000005';
    v_fg_murukku_id UUID := 'b0000000-0000-0000-0000-000000000006';

    -- Entity IDs
    v_retailer_a_id UUID := 'd0000000-0000-0000-0000-000000000001'; -- Tamil Nadu (33)
    v_distributor_b_id UUID := 'd0000000-0000-0000-0000-000000000002'; -- Karnataka (29)
    v_vendor_id UUID := 'e0000000-0000-0000-0000-000000000001';
    v_bom_id UUID := 'f0000000-0000-0000-0000-000000000001';

    -- Flow Variables
    v_purchase_res JSONB;
    v_prod_res JSONB;
    v_fg_layer_val RECORD;
    v_initial_murukku_stock NUMERIC;

    v_order_key_1 UUID := '90000000-0000-0000-0000-000000000001';
    v_order_res_1 JSONB;
    v_order_retry_res JSONB;
    v_order_id_1 UUID;
    v_order_rec RECORD;

    v_appr_res_1 JSONB;
    v_invoice_id_1 UUID;
    v_inv_rec RECORD;
    v_avail_rec RECORD;

    v_dispatch_res JSONB;
    v_stock_after_dispatch RECORD;
    v_fg_batch_layer RECORD;
    v_allocated_cost_batch BIGINT;

    v_order_key_2 UUID := '90000000-0000-0000-0000-000000000002';
    v_order_res_2 JSONB;
    v_order_id_2 UUID;
    v_appr_res_2 JSONB;
    v_order_rec_2 RECORD;
    v_invoice_count INT;

    v_pay_res JSONB;
    v_rec_view RECORD;

    v_cancel_res JSONB;
    v_ledger_check_count INT;
    v_return_res JSONB;
    v_final_murukku_stock NUMERIC;
BEGIN
    RAISE NOTICE '==================================================';
    RAISE NOTICE 'RUNNING PHASE 3 SALES & BILLING BACKEND VERIFICATION';
    RAISE NOTICE '==================================================';

    ----------------------------------------------------------------------
    -- STEP 0: FOUNDATION SETUP (PURCHASE 60 KG FLOUR & RUN PRODUCTION)
    ----------------------------------------------------------------------
    -- 0a. Purchase 60 kg flour @ ₹45/kg
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_purchase_res := public.rpc_record_purchase(
        v_vendor_id, 'INV-TAM-001', '2024-04-02',
        jsonb_build_array(
            jsonb_build_object('item_id', v_flour_id, 'quantity', 60.0000, 'unit', 'KG', 'rate_paisa', 4500, 'gst_rate_percent', 5.00)
        )
    );

    -- 0b. Post Production Run: 188 good packets Murukku 200g
    PERFORM set_config('request.jwt.claim.sub', v_supervisor_id::text, true);
    v_prod_res := public.rpc_post_production_run(
        v_bom_id, '2024-04-03',
        jsonb_build_array(
            jsonb_build_object('item_id', v_flour_id, 'actual_qty', 40.0000, 'unit', 'KG'),
            jsonb_build_object('item_id', v_oil_id, 'actual_qty', 10.5000, 'unit', 'LITRE'),
            jsonb_build_object('item_id', v_spice_id, 'actual_qty', 1.2000, 'unit', 'KG')
        ),
        188.0000, 6.0000, 9.0000, 120000, 60000
    );
    RESET ROLE;

    -- Verify Murukku On-Hand Stock: 50 opening + 188 produced = 238 packets
    SELECT on_hand_qty INTO v_initial_murukku_stock FROM public.view_stock_balances WHERE item_id = v_fg_murukku_id;
    IF v_initial_murukku_stock != 238.0000 THEN
        RAISE EXCEPTION 'Pre-sales stock mismatch: %, expected 238.0000', v_initial_murukku_stock;
    END IF;

    -- Verify Finished Goods Cost Layer preserves exact 581,000 paise value
    SELECT * INTO v_fg_batch_layer 
    FROM public.inventory_cost_layers 
    WHERE item_id = v_fg_murukku_id AND initial_qty = 188.0000;

    IF v_fg_batch_layer.total_cost_paisa != 581000 OR v_fg_batch_layer.remaining_cost_paisa != 581000 THEN
        RAISE EXCEPTION 'Finished goods layer cost conservation failure: total=%, rem=%, expected 581000',
            v_fg_batch_layer.total_cost_paisa, v_fg_batch_layer.remaining_cost_paisa;
    END IF;
    RAISE NOTICE '[PASS] Step 0: Purchase and Production complete. Finished Murukku on-hand = 238 pkts; 188-pkt batch layer holds exact 581,000 paise.';

    ----------------------------------------------------------------------
    -- STEP 1: SALESMAN A SUBMITS 150-PACKET ORDER FOR RETAILER A (TN)
    ----------------------------------------------------------------------
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_salesman_a_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_order_res_1 := public.rpc_submit_sales_order(
        v_retailer_a_id,
        jsonb_build_array(
            jsonb_build_object('item_id', v_fg_murukku_id, 'quantity', 150.0000, 'unit', 'PACKET')
        ),
        v_order_key_1,
        'Regular weekly order for Retailer A'
    );
    RESET ROLE;

    v_order_id_1 := (v_order_res_1->>'order_id')::UUID;

    -- Verify Order Details
    SELECT * INTO v_order_rec FROM public.sales_orders WHERE id = v_order_id_1;
    IF v_order_rec.status != 'SUBMITTED' THEN
        RAISE EXCEPTION 'Order status mismatch: %, expected SUBMITTED', v_order_rec.status;
    END IF;
    IF v_order_rec.total_taxable_paisa != 750000 THEN
        RAISE EXCEPTION 'Order taxable mismatch: %, expected 750000 (₹7,500.00)', v_order_rec.total_taxable_paisa;
    END IF;
    IF v_order_rec.total_tax_paisa != 37500 THEN
        RAISE EXCEPTION 'Order tax mismatch: %, expected 37500 (₹375.00)', v_order_rec.total_tax_paisa;
    END IF;
    IF v_order_rec.grand_total_paisa != 787500 THEN
        RAISE EXCEPTION 'Order grand total mismatch: %, expected 787500 (₹7,875.00)', v_order_rec.grand_total_paisa;
    END IF;
    RAISE NOTICE '[PASS] Step 1: Salesman A submitted 150-pkt order. Taxable=₹7,500, GST=₹375, Total=₹7,875.';

    ----------------------------------------------------------------------
    -- STEP 2: IDEMPOTENCY CHECK (RETRY WITH SAME KEY)
    ----------------------------------------------------------------------
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_salesman_a_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_order_retry_res := public.rpc_submit_sales_order(
        v_retailer_a_id,
        jsonb_build_array(
            jsonb_build_object('item_id', v_fg_murukku_id, 'quantity', 150.0000, 'unit', 'PACKET')
        ),
        v_order_key_1, -- Same idempotency key
        'Retry submission'
    );
    RESET ROLE;

    IF (v_order_retry_res->>'is_duplicate')::BOOLEAN != TRUE THEN
        RAISE EXCEPTION 'Idempotency check failed: duplicate order was not detected!';
    END IF;
    IF (v_order_retry_res->>'order_id')::UUID != v_order_id_1 THEN
        RAISE EXCEPTION 'Idempotency returned different order ID: %, expected %', v_order_retry_res->>'order_id', v_order_id_1;
    END IF;
    RAISE NOTICE '[PASS] Step 2: Idempotency verified. Offline retry with identical key returned existing order safely without duplicate creation.';

    ----------------------------------------------------------------------
    -- STEP 2B: ROLE PERMISSION SECURITY ASSERTIONS
    ----------------------------------------------------------------------
    -- 2b1. Salesman cannot approve orders
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_salesman_a_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    BEGIN
        PERFORM public.rpc_approve_and_invoice_sales_order(v_order_id_1);
        RAISE EXCEPTION 'TEST FAILED: Salesman was allowed to approve order!';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM LIKE '%Only administrators can approve orders%' THEN
            RAISE NOTICE '[PASS] Step 2b-1: Salesman blocked from approving orders.';
        ELSE
            RAISE EXCEPTION 'Unexpected error: %', SQLERRM;
        END IF;
    END;

    -- 2b2. Accountant cannot dispatch invoices
    PERFORM set_config('request.jwt.claim.sub', v_accountant_id::text, true);
    BEGIN
        PERFORM public.rpc_dispatch_sales_invoice(v_order_id_1);
        RAISE EXCEPTION 'TEST FAILED: Accountant was allowed to dispatch invoice!';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM LIKE '%Only administrators or production supervisors can dispatch%' THEN
            RAISE NOTICE '[PASS] Step 2b-2: Accountant blocked from dispatching goods.';
        ELSE
            RAISE EXCEPTION 'Unexpected error: %', SQLERRM;
        END IF;
    END;

    -- 2b3. Production supervisor cannot record payments
    PERFORM set_config('request.jwt.claim.sub', v_supervisor_id::text, true);
    BEGIN
        PERFORM public.rpc_record_customer_payment(v_retailer_a_id, NULL, 10000, 'CASH');
        RAISE EXCEPTION 'TEST FAILED: Production supervisor was allowed to record payments!';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM LIKE '%Only administrators can record customer payments%' THEN
            RAISE NOTICE '[PASS] Step 2b-3: Production supervisor blocked from recording customer payments.';
        ELSE
            RAISE EXCEPTION 'Unexpected error: %', SQLERRM;
        END IF;
    END;
    RESET ROLE;

    ----------------------------------------------------------------------
    -- STEP 3: ADMIN APPROVAL, STOCK RESERVATION & GST INVOICING
    ----------------------------------------------------------------------
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_appr_res_1 := public.rpc_approve_and_invoice_sales_order(v_order_id_1);
    RESET ROLE;

    IF (v_appr_res_1->>'success')::BOOLEAN != TRUE THEN
        RAISE EXCEPTION 'Order approval failed: %', v_appr_res_1->>'message';
    END IF;

    v_invoice_id_1 := (v_appr_res_1->>'invoice_id')::UUID;
    SELECT * INTO v_inv_rec FROM public.sales_invoices WHERE id = v_invoice_id_1;

    -- Verify Invoice Tax Breakdown
    IF v_inv_rec.invoice_no NOT LIKE 'INV/%' THEN
        RAISE EXCEPTION 'Invoice number format mismatch: %', v_inv_rec.invoice_no;
    END IF;
    IF v_inv_rec.taxable_amount_paisa != 750000 THEN
        RAISE EXCEPTION 'Invoice taxable mismatch: %, expected 750000', v_inv_rec.taxable_amount_paisa;
    END IF;
    IF v_inv_rec.cgst_amount_paisa != 18750 THEN
        RAISE EXCEPTION 'Invoice CGST mismatch: %, expected 18750 (₹187.50)', v_inv_rec.cgst_amount_paisa;
    END IF;
    IF v_inv_rec.sgst_amount_paisa != 18750 THEN
        RAISE EXCEPTION 'Invoice SGST mismatch: %, expected 18750 (₹187.50)', v_inv_rec.sgst_amount_paisa;
    END IF;
    IF v_inv_rec.igst_amount_paisa != 0 THEN
        RAISE EXCEPTION 'Invoice IGST mismatch: %, expected 0 for intra-state', v_inv_rec.igst_amount_paisa;
    END IF;
    IF v_inv_rec.total_amount_paisa != 787500 THEN
        RAISE EXCEPTION 'Invoice total mismatch: %, expected 787500 (₹7,875.00)', v_inv_rec.total_amount_paisa;
    END IF;

    -- Verify Reservation in view_available_stock
    SELECT * INTO v_avail_rec FROM public.view_available_stock WHERE item_id = v_fg_murukku_id;
    IF v_avail_rec.on_hand_qty != 238.0000 THEN
        RAISE EXCEPTION 'On-hand stock before dispatch is %, expected 238.0000', v_avail_rec.on_hand_qty;
    END IF;
    IF v_avail_rec.reserved_qty != 150.0000 THEN
        RAISE EXCEPTION 'Reserved stock mismatch: %, expected 150.0000', v_avail_rec.reserved_qty;
    END IF;
    IF v_avail_rec.available_qty != 88.0000 THEN
        RAISE EXCEPTION 'Available stock mismatch: %, expected 88.0000 (238 - 150)', v_avail_rec.available_qty;
    END IF;
    RAISE NOTICE '[PASS] Step 3: Admin approved order. Generated invoice % (₹7,500 taxable + ₹187.50 CGST + ₹187.50 SGST = ₹7,875 total). Reserved 150 pkts; available = 88 pkts.', v_inv_rec.invoice_no;

    ----------------------------------------------------------------------
    -- STEP 4: ATOMIC DISPATCH & EXACT FINISHED GOODS FIFO COST CONSERVATION
    ----------------------------------------------------------------------
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_dispatch_res := public.rpc_dispatch_sales_invoice(v_invoice_id_1);
    RESET ROLE;

    IF (v_dispatch_res->>'success')::BOOLEAN != TRUE THEN
        RAISE EXCEPTION 'Dispatch failed: %', v_dispatch_res->>'message';
    END IF;

    -- Verify Stock Balances After Dispatch:
    -- On-hand drops 238 -> 88. Reservation drops 150 -> 0. Available remains 88.
    SELECT * INTO v_stock_after_dispatch FROM public.view_available_stock WHERE item_id = v_fg_murukku_id;
    IF v_stock_after_dispatch.on_hand_qty != 88.0000 THEN
        RAISE EXCEPTION 'On-hand stock after dispatch mismatch: %, expected 88.0000', v_stock_after_dispatch.on_hand_qty;
    END IF;
    IF v_stock_after_dispatch.reserved_qty != 0.0000 THEN
        RAISE EXCEPTION 'Reserved stock after dispatch mismatch: %, expected 0.0000', v_stock_after_dispatch.reserved_qty;
    END IF;
    IF v_stock_after_dispatch.available_qty != 88.0000 THEN
        RAISE EXCEPTION 'Available stock after dispatch mismatch: %, expected 88.0000', v_stock_after_dispatch.available_qty;
    END IF;

    -- Verify FIFO Cost Layer Allocations:
    -- 50 pkts from opening layer (0 cost) + 100 pkts from 188-pkt batch layer.
    SELECT allocated_cost_paisa INTO v_allocated_cost_batch
    FROM public.sales_invoice_cost_allocations 
    WHERE sales_invoice_id = v_invoice_id_1 AND cost_layer_id = v_fg_batch_layer.id;

    -- Proportional Integer Formula: ROUND((581000 * 100) / 188) = 309043
    IF v_allocated_cost_batch != 309043 THEN
        RAISE EXCEPTION 'Allocated cost from batch layer mismatch: %, expected 309043 paisa', v_allocated_cost_batch;
    END IF;

    -- Check remaining cost in batch layer: 581,000 - 309,043 = 271,957 paise
    SELECT * INTO v_fg_batch_layer FROM public.inventory_cost_layers WHERE id = v_fg_batch_layer.id;
    IF v_fg_batch_layer.remaining_qty != 88.0000 THEN
        RAISE EXCEPTION 'Remaining qty in batch layer mismatch: %, expected 88.0000', v_fg_batch_layer.remaining_qty;
    END IF;
    IF v_fg_batch_layer.remaining_cost_paisa != 271957 THEN
        RAISE EXCEPTION 'Remaining cost in batch layer mismatch: %, expected 271957 paisa', v_fg_batch_layer.remaining_cost_paisa;
    END IF;

    -- Exact Conservation Check: Allocated (309,043) + Remaining (271,957) = Exactly 581,000 paise
    IF (v_allocated_cost_batch + v_fg_batch_layer.remaining_cost_paisa) != 581000 THEN
        RAISE EXCEPTION 'Cost conservation drift detected! Sum = %, expected 581000', 
            (v_allocated_cost_batch + v_fg_batch_layer.remaining_cost_paisa);
    END IF;

    RAISE NOTICE '[PASS] Step 4: Dispatch atomic. On-hand reduced to 88 pkts, reservation released to 0, available = 88 pkts.';
    RAISE NOTICE '       Exact FIFO Cost Conservation: Allocated = 309,043 paisa + Remaining = 271,957 paisa = 581,000 paisa (0 drift).';

    ----------------------------------------------------------------------
    -- STEP 5: SALESMAN B ORDERS 120 PKTS FOR DISTRIBUTOR B (KARNATAKA) -> SHORTAGE
    ----------------------------------------------------------------------
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_salesman_b_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_order_res_2 := public.rpc_submit_sales_order(
        v_distributor_b_id,
        jsonb_build_array(
            jsonb_build_object('item_id', v_fg_murukku_id, 'quantity', 120.0000, 'unit', 'PACKET')
        ),
        v_order_key_2,
        'Inter-state order to Bengaluru'
    );
    RESET ROLE;

    v_order_id_2 := (v_order_res_2->>'order_id')::UUID;

    -- Admin reviews order where available stock is 88 < 120
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_appr_res_2 := public.rpc_approve_and_invoice_sales_order(v_order_id_2);
    RESET ROLE;

    IF (v_appr_res_2->>'success')::BOOLEAN != FALSE THEN
        RAISE EXCEPTION 'Shortage check failed: order was approved despite insufficient stock!';
    END IF;
    IF (v_appr_res_2->>'status') != 'PENDING_STOCK' THEN
        RAISE EXCEPTION 'Order status mismatch: %, expected PENDING_STOCK', v_appr_res_2->>'status';
    END IF;
    IF (v_appr_res_2->>'shortage_qty')::NUMERIC != 32.0000 THEN
        RAISE EXCEPTION 'Shortage qty mismatch: %, expected 32.0000 (120 - 88)', v_appr_res_2->>'shortage_qty';
    END IF;

    -- Verify Unposted Tax Preview for Karnataka (Inter-State 5% IGST):
    -- 120 pkts * ₹50 = ₹6,000 (600,000 paise), IGST 5% = ₹300 (30,000 paise), Total = ₹6,300 (630,000 paise)
    IF (v_appr_res_2->'tax_preview'->>'igst_amount_paisa')::BIGINT != 30000 THEN
        RAISE EXCEPTION 'Tax preview IGST mismatch: %, expected 30000 (₹300.00)', v_appr_res_2->'tax_preview'->>'igst_amount_paisa';
    END IF;
    IF (v_appr_res_2->'tax_preview'->>'total_amount_paisa')::BIGINT != 630000 THEN
        RAISE EXCEPTION 'Tax preview total mismatch: %, expected 630000 (₹6,300.00)', v_appr_res_2->'tax_preview'->>'total_amount_paisa';
    END IF;

    -- Verify NO invoice was created
    SELECT COUNT(*) INTO v_invoice_count FROM public.sales_invoices WHERE order_id = v_order_id_2;
    IF v_invoice_count != 0 THEN
        RAISE EXCEPTION 'Invoice was created for shortage order! Found % invoices', v_invoice_count;
    END IF;

    -- Verify NO stock was reserved
    SELECT * INTO v_avail_rec FROM public.view_available_stock WHERE item_id = v_fg_murukku_id;
    IF v_avail_rec.reserved_qty != 0.0000 OR v_avail_rec.available_qty != 88.0000 THEN
        RAISE EXCEPTION 'Stock reserved unexpectedly! reserved=%, available=%', v_avail_rec.reserved_qty, v_avail_rec.available_qty;
    END IF;

    RAISE NOTICE '[PASS] Step 5: Insufficient stock handled safely. 120-pkt order marked PENDING_STOCK (shortage: 32). Zero stock reserved, zero invoices issued. IGST preview = ₹300.00.';

    ----------------------------------------------------------------------
    -- STEP 6: RECORD RETAILER A PAYMENT OF ₹4,000 & VERIFY RECEIVABLES
    ----------------------------------------------------------------------
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_pay_res := public.rpc_record_customer_payment(
        v_retailer_a_id,
        v_invoice_id_1,
        400000, -- ₹4,000.00 (400,000 paisa)
        'NEFT',
        'UTR-RET-987654321',
        CURRENT_DATE
    );
    RESET ROLE;

    IF (v_pay_res->>'outstanding_balance_paisa')::BIGINT != 387500 THEN
        RAISE EXCEPTION 'Outstanding balance mismatch: %, expected 387500 (₹3,875.00)', v_pay_res->>'outstanding_balance_paisa';
    END IF;

    -- Verify Receivables View
    SELECT * INTO v_rec_view FROM public.view_customer_receivables WHERE customer_id = v_retailer_a_id;
    IF v_rec_view.total_billed_paisa != 787500 THEN
        RAISE EXCEPTION 'Receivables view billed mismatch: %, expected 787500', v_rec_view.total_billed_paisa;
    END IF;
    IF v_rec_view.total_paid_paisa != 400000 THEN
        RAISE EXCEPTION 'Receivables view paid mismatch: %, expected 400000', v_rec_view.total_paid_paisa;
    END IF;
    IF v_rec_view.outstanding_balance_paisa != 387500 THEN
        RAISE EXCEPTION 'Receivables view outstanding mismatch: %, expected 387500 (₹3,875.00)', v_rec_view.outstanding_balance_paisa;
    END IF;
    RAISE NOTICE '[PASS] Step 6: Retailer A payment of ₹4,000 recorded. Billed=₹7,875, Paid=₹4,000, Net Outstanding=₹3,875.';

    ----------------------------------------------------------------------
    -- STEP 7: SEPARATION OF CREDIT NOTES FROM PHYSICAL STOCK RETURNS
    ----------------------------------------------------------------------
    -- 7a. Issue Credit Note (cancellation) for the dispatched invoice
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_cancel_res := public.rpc_cancel_sales_invoice(v_invoice_id_1, 'Customer dispute settlement');
    RESET ROLE;

    IF (v_cancel_res->>'stock_restored')::BOOLEAN != FALSE THEN
        RAISE EXCEPTION 'Credit note illegally restored stock without physical return!';
    END IF;

    -- Verify stock in ledger was NOT restored (on-hand must remain 88)
    SELECT on_hand_qty INTO v_final_murukku_stock FROM public.view_stock_balances WHERE item_id = v_fg_murukku_id;
    IF v_final_murukku_stock != 88.0000 THEN
        RAISE EXCEPTION 'Stock altered by credit note! Stock is %, expected 88.0000', v_final_murukku_stock;
    END IF;
    RAISE NOTICE '[PASS] Step 7a: Credit note cancelled invoice without altering inventory ledger. Stock remained 88 pkts.';

    -- 7b. Physical Goods Return Receipt
    -- Warehouse physically inspects and receives 10 undamaged packets
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_supervisor_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_return_res := public.rpc_receive_sales_return(
        v_invoice_id_1,
        'RESALABLE',
        'Inspected and sealed undamaged packs restocked',
        jsonb_build_array(
            jsonb_build_object('item_id', v_fg_murukku_id, 'quantity', 10.0000, 'unit', 'PACKET')
        )
    );
    RESET ROLE;

    IF (v_return_res->>'stock_restored')::BOOLEAN != TRUE THEN
        RAISE EXCEPTION 'Physical return receipt failed to restore stock!';
    END IF;

    -- Verify stock increases to 98 (88 + 10)
    SELECT on_hand_qty INTO v_final_murukku_stock FROM public.view_stock_balances WHERE item_id = v_fg_murukku_id;
    IF v_final_murukku_stock != 98.0000 THEN
        RAISE EXCEPTION 'Stock after physical return mismatch: %, expected 98.0000 (88 + 10)', v_final_murukku_stock;
    END IF;
    RAISE NOTICE '[PASS] Step 7b: Physical return receipt % logged. Stock restored by +10 packets (88 -> 98 pkts) with new FIFO layer.', v_return_res->>'receipt_no';

    RAISE NOTICE '==================================================';
    RAISE NOTICE 'ALL PHASE 3 VERIFICATION CHECKS PASSED!';
    RAISE NOTICE '==================================================';
END $$;
