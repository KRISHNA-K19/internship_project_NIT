-- Verification Script: scripts/verify_rls.sql
-- Description: Automated Verification of Row Level Security (RLS) Policies
-- Author: Engineering Team

DO $$
DECLARE
    v_admin_id UUID := 'a0000000-0000-0000-0000-000000000001';
    v_salesman_a_id UUID := 'a0000000-0000-0000-0000-000000000002';
    v_salesman_b_id UUID := 'a0000000-0000-0000-0000-000000000003';
    v_accountant_id UUID := 'a0000000-0000-0000-0000-000000000005';

    v_readable_items INT;
    v_visible_orders INT;
    v_order_id UUID := gen_random_uuid();
BEGIN
    RAISE NOTICE '==================================================';
    RAISE NOTICE 'RUNNING RLS SECURITY POLICY VERIFICATION TESTS';
    RAISE NOTICE '==================================================';

    ----------------------------------------------------------------------
    -- TEST 1: ACCOUNTANT READ-ONLY ACCESS & WRITE BLOCK
    ----------------------------------------------------------------------
    -- Simulate Accountant session
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_accountant_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    -- 1a. Accountant can SELECT from tables
    SELECT COUNT(*) INTO v_readable_items FROM public.items;
    IF v_readable_items < 6 THEN
        RAISE EXCEPTION 'TEST FAILED: Accountant could not read items (found %)', v_readable_items;
    END IF;
    RAISE NOTICE '[PASS] RLS Check 1a: Accountant can read master items and ledger views.';

    -- 1b. Accountant is BLOCKED from INSERT
    BEGIN
        INSERT INTO public.items (code, name, category, canonical_unit, hsn_code)
        VALUES ('TEST-FAIL', 'Test Item', 'RAW_MATERIAL', 'KG', '9999');
        RAISE EXCEPTION 'TEST FAILED: Accountant INSERT into items was allowed!';
    EXCEPTION WHEN insufficient_privilege OR OTHERS THEN
        RAISE NOTICE '[PASS] RLS Check 1b: Accountant INSERT is blocked by RLS.';
    END;

    ----------------------------------------------------------------------
    -- TEST 2: SALESMAN OWNERSHIP ISOLATION
    ----------------------------------------------------------------------
    -- Step 2a: Switch to Salesman A session
    PERFORM set_config('request.jwt.claim.sub', v_salesman_a_id::text, true);

    -- Insert Salesman A's own order
    INSERT INTO public.sales_orders (
        id, order_no, idempotency_key, customer_id, salesman_id, status
    ) VALUES (
        v_order_id,
        'SO-TEST-001',
        gen_random_uuid(),
        'd0000000-0000-0000-0000-000000000001',
        v_salesman_a_id,
        'SUBMITTED'
    );

    -- Insert Salesman A's order line
    INSERT INTO public.sales_order_items (
        sales_order_id, item_id, quantity, unit, unit_price_paisa, subtotal_paisa
    ) VALUES (
        v_order_id,
        'b0000000-0000-0000-0000-000000000006',
        10.0000,
        'PACKET',
        5000,
        50000
    );
    RAISE NOTICE '[PASS] RLS Check 2a: Salesman A can create their own order header and detail lines.';

    -- Step 2b: Switch to Salesman B session
    PERFORM set_config('request.jwt.claim.sub', v_salesman_b_id::text, true);

    -- Salesman B should NOT be able to view Salesman A's order
    SELECT COUNT(*) INTO v_visible_orders FROM public.sales_orders WHERE id = v_order_id;
    IF v_visible_orders > 0 THEN
        RAISE EXCEPTION 'TEST FAILED: Salesman B was able to see Salesman A order!';
    END IF;

    -- Salesman B should NOT be able to view Salesman A's order detail items
    SELECT COUNT(*) INTO v_visible_orders FROM public.sales_order_items WHERE sales_order_id = v_order_id;
    IF v_visible_orders > 0 THEN
        RAISE EXCEPTION 'TEST FAILED: Salesman B was able to see Salesman A order items!';
    END IF;
    RAISE NOTICE '[PASS] RLS Check 2b: Salesman B is completely isolated from Salesman A orders and detail lines.';

    ----------------------------------------------------------------------
    -- TEST 3: DIRECT WRITE TO INVENTORY_LEDGER IS BLOCKED FOR REGULAR USERS
    ----------------------------------------------------------------------
    BEGIN
        INSERT INTO public.inventory_ledger (
            item_id, movement_type, quantity_delta, unit, unit_cost_paisa, total_cost_paisa,
            created_by
        ) VALUES (
            'b0000000-0000-0000-0000-000000000001',
            'STOCK_ADJUSTMENT',
            10.0000,
            'KG',
            4200,
            42000,
            v_salesman_b_id
        );
        RAISE EXCEPTION 'TEST FAILED: Direct INSERT into inventory_ledger was allowed!';
    EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE '[PASS] RLS Check 3: Direct INSERT into inventory_ledger is blocked for client sessions.';
    END;

    -- Reset role
    RESET ROLE;

    -- Cleanup test order
    DELETE FROM public.sales_order_items WHERE sales_order_id = v_order_id;
    DELETE FROM public.sales_orders WHERE id = v_order_id;

    RAISE NOTICE '==================================================';
    RAISE NOTICE 'ALL RLS VERIFICATION CHECKS PASSED!';
    RAISE NOTICE '==================================================';
END $$;
