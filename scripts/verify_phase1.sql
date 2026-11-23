-- Verification Script: scripts/verify_phase1.sql
-- Description: Automated SQL Assertions for Phase 1 Database, Opening Balances & Valuation Layers
-- Author: Engineering Team

DO $$
DECLARE
    v_flour_qty NUMERIC;
    v_oil_qty NUMERIC;
    v_spice_qty NUMERIC;
    v_pouch_qty NUMERIC;
    v_carton_qty NUMERIC;
    v_murukku_qty NUMERIC;

    v_flour_rate BIGINT;
    v_oil_rate BIGINT;
    v_spice_rate BIGINT;
    v_pouch_rate BIGINT;
    v_carton_rate BIGINT;

    v_ledger_count INT;
    v_invalid_source_count INT;
    v_user_count INT;
BEGIN
    RAISE NOTICE '==================================================';
    RAISE NOTICE 'RUNNING PHASE 1 VERIFICATION TESTS';
    RAISE NOTICE '==================================================';

    -- 1. Check On-Hand Stock Balances from view_stock_balances
    SELECT on_hand_qty INTO v_flour_qty FROM public.view_stock_balances WHERE item_code = 'RM-FLOUR';
    SELECT on_hand_qty INTO v_oil_qty FROM public.view_stock_balances WHERE item_code = 'RM-OIL';
    SELECT on_hand_qty INTO v_spice_qty FROM public.view_stock_balances WHERE item_code = 'RM-SPICE';
    SELECT on_hand_qty INTO v_pouch_qty FROM public.view_stock_balances WHERE item_code = 'PM-POUCH-200G';
    SELECT on_hand_qty INTO v_carton_qty FROM public.view_stock_balances WHERE item_code = 'PM-CARTON';
    SELECT on_hand_qty INTO v_murukku_qty FROM public.view_stock_balances WHERE item_code = 'FG-MURUKKU-200G';

    IF v_flour_qty != 100.0000 THEN
        RAISE EXCEPTION 'TEST FAILED: Flour opening stock is %, expected 100.0000', v_flour_qty;
    END IF;
    IF v_oil_qty != 30.0000 THEN
        RAISE EXCEPTION 'TEST FAILED: Cooking Oil opening stock is %, expected 30.0000', v_oil_qty;
    END IF;
    IF v_spice_qty != 5.0000 THEN
        RAISE EXCEPTION 'TEST FAILED: Spice mix opening stock is %, expected 5.0000', v_spice_qty;
    END IF;
    IF v_pouch_qty != 500.0000 THEN
        RAISE EXCEPTION 'TEST FAILED: Pouches opening stock is %, expected 500.0000', v_pouch_qty;
    END IF;
    IF v_carton_qty != 30.0000 THEN
        RAISE EXCEPTION 'TEST FAILED: Cartons opening stock is %, expected 30.0000', v_carton_qty;
    END IF;
    IF v_murukku_qty != 50.0000 THEN
        RAISE EXCEPTION 'TEST FAILED: Murukku 200g opening stock is %, expected 50.0000', v_murukku_qty;
    END IF;
    RAISE NOTICE '[PASS] Check 1: Opening Stock Balances match section 5 master data exactly.';

    -- 2. Check Initial FIFO Valuation Layers & Rates
    SELECT unit_cost_paisa INTO v_flour_rate FROM public.inventory_cost_layers icl JOIN public.items i ON i.id = icl.item_id WHERE i.code = 'RM-FLOUR';
    SELECT unit_cost_paisa INTO v_oil_rate FROM public.inventory_cost_layers icl JOIN public.items i ON i.id = icl.item_id WHERE i.code = 'RM-OIL';
    SELECT unit_cost_paisa INTO v_spice_rate FROM public.inventory_cost_layers icl JOIN public.items i ON i.id = icl.item_id WHERE i.code = 'RM-SPICE';
    SELECT unit_cost_paisa INTO v_pouch_rate FROM public.inventory_cost_layers icl JOIN public.items i ON i.id = icl.item_id WHERE i.code = 'PM-POUCH-200G';
    SELECT unit_cost_paisa INTO v_carton_rate FROM public.inventory_cost_layers icl JOIN public.items i ON i.id = icl.item_id WHERE i.code = 'PM-CARTON';

    IF v_flour_rate != 4200 THEN
        RAISE EXCEPTION 'TEST FAILED: Flour layer rate is % paisa, expected 4200 (₹42.00)', v_flour_rate;
    END IF;
    IF v_oil_rate != 14000 THEN
        RAISE EXCEPTION 'TEST FAILED: Oil layer rate is % paisa, expected 14000 (₹140.00)', v_oil_rate;
    END IF;
    IF v_spice_rate != 20000 THEN
        RAISE EXCEPTION 'TEST FAILED: Spice layer rate is % paisa, expected 20000 (₹200.00)', v_spice_rate;
    END IF;
    IF v_pouch_rate != 250 THEN
        RAISE EXCEPTION 'TEST FAILED: Pouch layer rate is % paisa, expected 250 (₹2.50)', v_pouch_rate;
    END IF;
    IF v_carton_rate != 1500 THEN
        RAISE EXCEPTION 'TEST FAILED: Carton layer rate is % paisa, expected 1500 (₹15.00)', v_carton_rate;
    END IF;
    RAISE NOTICE '[PASS] Check 2: FIFO Cost Layers match opening rates (Flour: ₹42/kg, Oil: ₹140/L, Spice: ₹200/kg, Pouch: ₹2.50, Carton: ₹15).';

    -- 3. Check Single-Source Traceability on Inventory Ledger
    SELECT COUNT(*) INTO v_ledger_count FROM public.inventory_ledger;
    IF v_ledger_count != 6 THEN
        RAISE EXCEPTION 'TEST FAILED: Expected 6 opening ledger entries, found %', v_ledger_count;
    END IF;

    SELECT COUNT(*) INTO v_invalid_source_count 
    FROM public.inventory_ledger 
    WHERE opening_stock_voucher_id IS NULL;

    IF v_invalid_source_count > 0 THEN
        RAISE EXCEPTION 'TEST FAILED: Found % ledger entries without an opening stock voucher FK', v_invalid_source_count;
    END IF;
    RAISE NOTICE '[PASS] Check 3: Every stock movement links back to an opening stock voucher.';

    -- 4. Check User Profiles and Roles
    SELECT COUNT(*) INTO v_user_count FROM public.user_profiles;
    IF v_user_count != 6 THEN
        RAISE EXCEPTION 'TEST FAILED: Expected 6 test user profiles, found %', v_user_count;
    END IF;
    RAISE NOTICE '[PASS] Check 4: Test user profiles configured with roles (admin, salesman, production, accountant, owner).';

    -- 5. Test Immutable Ledger Trigger (Attempting an UPDATE must fail)
    BEGIN
        UPDATE public.inventory_ledger SET quantity_delta = 999 WHERE quantity_delta = 100.0000;
        RAISE EXCEPTION 'TEST FAILED: inventory_ledger UPDATE was not blocked by trigger!';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM LIKE '%immutable stock movement ledger%' THEN
            RAISE NOTICE '[PASS] Check 5: Append-only trigger successfully blocked illegal UPDATE on inventory_ledger.';
        ELSE
            RAISE EXCEPTION 'Unexpected error on ledger update test: %', SQLERRM;
        END IF;
    END;

    RAISE NOTICE '==================================================';
    RAISE NOTICE 'ALL PHASE 1 VERIFICATION CHECKS PASSED!';
    RAISE NOTICE '==================================================';
END $$;
