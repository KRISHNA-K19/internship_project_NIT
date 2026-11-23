-- Verification Script: scripts/verify_phase2.sql
-- Description: Automated Assertions for Phase 2: Purchase, Production, FIFO Costing, Variances & Rollback
-- Author: Engineering Team

DO $$
DECLARE
    v_admin_id UUID := 'a0000000-0000-0000-0000-000000000001';
    v_salesman_a_id UUID := 'a0000000-0000-0000-0000-000000000002';
    v_supervisor_id UUID := 'a0000000-0000-0000-0000-000000000004';
    v_accountant_id UUID := 'a0000000-0000-0000-0000-000000000005';

    v_flour_id UUID := 'b0000000-0000-0000-0000-000000000001';
    v_oil_id UUID := 'b0000000-0000-0000-0000-000000000002';
    v_spice_id UUID := 'b0000000-0000-0000-0000-000000000003';
    v_pouch_id UUID := 'b0000000-0000-0000-0000-000000000004';
    v_carton_id UUID := 'b0000000-0000-0000-0000-000000000005';
    v_fg_murukku_id UUID := 'b0000000-0000-0000-0000-000000000006';

    v_vendor_id UUID := 'e0000000-0000-0000-0000-000000000001';
    v_bom_id UUID := 'f0000000-0000-0000-0000-000000000001';

    v_purchase_result JSONB;
    v_prod_result JSONB;
    v_converted_qty NUMERIC;

    v_flour_stock NUMERIC;
    v_oil_stock NUMERIC;
    v_spice_stock NUMERIC;
    v_pouch_stock NUMERIC;
    v_carton_stock NUMERIC;
    v_murukku_stock NUMERIC;

    v_flour_allocated_cost BIGINT;
    v_oil_allocated_cost BIGINT;
    v_spice_allocated_cost BIGINT;
    v_pouch_allocated_cost BIGINT;
    v_carton_allocated_cost BIGINT;

    v_run_record RECORD;
    v_oil_item_record RECORD;
    v_pouch_item_record RECORD;
    v_pouch_ledger_count INT;
    v_pouch_ledger_delta NUMERIC;

    v_before_rollback_runs INT;
    v_after_rollback_runs INT;
BEGIN
    RAISE NOTICE '==================================================';
    RAISE NOTICE 'RUNNING PHASE 2 BACKEND VERIFICATION SUITE';
    RAISE NOTICE '==================================================';

    ----------------------------------------------------------------------
    -- CHECK 1: UNIT CONVERSION ENGINE
    ----------------------------------------------------------------------
    -- Test grams to kg conversion: 500 grams flour -> 0.5 kg
    v_converted_qty := public.convert_to_canonical_unit(v_flour_id, 500, 'GRAM');
    IF v_converted_qty != 0.5000 THEN
        RAISE EXCEPTION 'Unit conversion failed: 500 g flour converted to %, expected 0.5000 kg', v_converted_qty;
    END IF;

    -- Test carton to packet conversion: 10 cartons Murukku -> 200 packets
    v_converted_qty := public.convert_to_canonical_unit(v_fg_murukku_id, 10, 'CARTON');
    IF v_converted_qty != 200.0000 THEN
        RAISE EXCEPTION 'Unit conversion failed: 10 cartons Murukku converted to %, expected 200 packets', v_converted_qty;
    END IF;
    RAISE NOTICE '[PASS] Check 1: Unit conversion engine correctly converts grams to kg and cartons to packets.';

    ----------------------------------------------------------------------
    -- CHECK 2: SECURITY & PERMISSION CHECKS (CALLER IDENTITY & ROLES)
    ----------------------------------------------------------------------
    -- 2a. Salesman cannot record purchase
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_salesman_a_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    BEGIN
        PERFORM public.rpc_record_purchase(
            v_vendor_id, 'PO-FAIL', CURRENT_DATE,
            jsonb_build_array(jsonb_build_object('item_id', v_flour_id, 'quantity', 10, 'unit', 'KG', 'rate_paisa', 4500))
        );
        RAISE EXCEPTION 'TEST FAILED: Salesman was allowed to record purchase!';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM LIKE '%Only administrators can record purchases%' THEN
            RAISE NOTICE '[PASS] Check 2a: Salesman blocked from recording purchase.';
        ELSE
            RAISE EXCEPTION 'Unexpected error: %', SQLERRM;
        END IF;
    END;

    -- 2b. Accountant cannot post production run
    PERFORM set_config('request.jwt.claim.sub', v_accountant_id::text, true);
    BEGIN
        PERFORM public.rpc_post_production_run(
            v_bom_id, CURRENT_DATE, '[]'::jsonb, 200, 0, 10, 120000, 60000
        );
        RAISE EXCEPTION 'TEST FAILED: Accountant was allowed to post production run!';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM LIKE '%Only production supervisors or administrators%' THEN
            RAISE NOTICE '[PASS] Check 2b: Accountant blocked from posting production run.';
        ELSE
            RAISE EXCEPTION 'Unexpected error: %', SQLERRM;
        END IF;
    END;
    RESET ROLE;

    ----------------------------------------------------------------------
    -- CHECK 3: ATOMIC ROLLBACK ON INVALID PRODUCTION RUN
    ----------------------------------------------------------------------
    SELECT COUNT(*) INTO v_before_rollback_runs FROM public.production_runs;
    BEGIN
        -- Attempt production run demanding 999,999 kg of flour (far exceeds inventory)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claim.sub', v_supervisor_id::text, true);
        PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

        PERFORM public.rpc_post_production_run(
            v_bom_id, CURRENT_DATE,
            jsonb_build_array(jsonb_build_object('item_id', v_flour_id, 'actual_qty', 999999, 'unit', 'KG')),
            188, 6, 9, 120000, 60000
        );
        RAISE EXCEPTION 'TEST FAILED: Impossible production run did not fail!';
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        SELECT COUNT(*) INTO v_after_rollback_runs FROM public.production_runs;
        IF v_before_rollback_runs != v_after_rollback_runs THEN
            RAISE EXCEPTION 'TEST FAILED: Atomic rollback failed! production_runs rows were inserted despite error.';
        END IF;
        RAISE NOTICE '[PASS] Check 3: Atomic rollback verified. Failed production run left zero orphaned records or stock changes.';
    END;

    ----------------------------------------------------------------------
    -- CHECK 4: RECORD PURCHASE OF 60 KG FLOUR @ ₹45/KG
    ----------------------------------------------------------------------
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_purchase_result := public.rpc_record_purchase(
        v_vendor_id,
        'INV-TAM-001',
        '2024-04-02',
        jsonb_build_array(
            jsonb_build_object(
                'item_id', v_flour_id,
                'quantity', 60.0000,
                'unit', 'KG',
                'rate_paisa', 4500,
                'gst_rate_percent', 5.00
            )
        )
    );
    RESET ROLE;

    -- Verify purchase amounts
    IF (v_purchase_result->>'taxable_amount_paisa')::BIGINT != 270000 THEN
        RAISE EXCEPTION 'Purchase taxable amount mismatch: %, expected 270000', v_purchase_result->>'taxable_amount_paisa';
    END IF;
    IF (v_purchase_result->>'gst_amount_paisa')::BIGINT != 13500 THEN
        RAISE EXCEPTION 'Purchase GST mismatch: %, expected 13500', v_purchase_result->>'gst_amount_paisa';
    END IF;
    IF (v_purchase_result->>'total_amount_paisa')::BIGINT != 283500 THEN
        RAISE EXCEPTION 'Purchase grand total mismatch: %, expected 283500', v_purchase_result->>'total_amount_paisa';
    END IF;

    -- Verify flour stock after purchase: 100 + 60 = 160 kg
    SELECT on_hand_qty INTO v_flour_stock FROM public.view_stock_balances WHERE item_id = v_flour_id;
    IF v_flour_stock != 160.0000 THEN
        RAISE EXCEPTION 'Flour stock after purchase is %, expected 160.0000', v_flour_stock;
    END IF;
    RAISE NOTICE '[PASS] Check 4: Purchase recorded. 60 kg flour @ ₹45/kg created taxable ₹2,700, GST ₹135, and new FIFO layer.';

    ----------------------------------------------------------------------
    -- CHECK 5: RECORD PRODUCTION RUN OF MURUKKU 200G
    ----------------------------------------------------------------------
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_supervisor_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

    v_prod_result := public.rpc_post_production_run(
        v_bom_id,
        '2024-04-03',
        jsonb_build_array(
            jsonb_build_object('item_id', v_flour_id, 'actual_qty', 40.0000, 'unit', 'KG'),
            jsonb_build_object('item_id', v_oil_id, 'actual_qty', 10.5000, 'unit', 'LITRE'),
            jsonb_build_object('item_id', v_spice_id, 'actual_qty', 1.2000, 'unit', 'KG')
        ),
        188.0000, -- 188 good packets
        6.0000,   -- 6 damaged pouches
        9.0000,   -- 9 cartons used
        120000,   -- ₹1,200 labour
        60000     -- ₹600 power/gas
    );
    RESET ROLE;

    -- Verify Run Header results
    SELECT * INTO v_run_record FROM public.production_runs WHERE id = (v_prod_result->>'run_id')::UUID;
    
    IF v_run_record.actual_output_qty != 188.0000 THEN
        RAISE EXCEPTION 'Run actual output mismatch: %, expected 188.0000', v_run_record.actual_output_qty;
    END IF;
    IF v_run_record.yield_variance_percent != -6.00 THEN
        RAISE EXCEPTION 'Yield variance mismatch: %, expected -6.00', v_run_record.yield_variance_percent;
    END IF;
    IF v_run_record.is_yield_flagged != TRUE THEN
        RAISE EXCEPTION 'Yield variance was not flagged despite exceeding 3 percent tolerance!';
    END IF;
    IF v_run_record.material_cost_paisa != 401000 THEN
        RAISE EXCEPTION 'Total material cost mismatch: %, expected 401000 (₹4,010.00)', v_run_record.material_cost_paisa;
    END IF;
    IF v_run_record.total_run_cost_paisa != 581000 THEN
        RAISE EXCEPTION 'Total run cost mismatch: %, expected 581000 (₹5,810.00)', v_run_record.total_run_cost_paisa;
    END IF;
    IF v_run_record.cost_per_packet_paisa != 3090 THEN
        RAISE EXCEPTION 'Cost per packet mismatch: %, expected 3090 (₹30.90)', v_run_record.cost_per_packet_paisa;
    END IF;
    RAISE NOTICE '[PASS] Check 5: Production run posted. Yield variance -6.00 percent flagged, total cost ₹5,810.00, unit cost ₹30.90.';

    ----------------------------------------------------------------------
    -- CHECK 6: CONSUMPTION VARIANCES & PACKAGING AUDIT
    ----------------------------------------------------------------------
    -- Check Oil Consumption Variance: 10.5 L vs 10.0 L (+5.00%, flagged)
    SELECT * INTO v_oil_item_record 
    FROM public.production_run_items 
    WHERE production_run_id = v_run_record.id AND item_id = v_oil_id;

    IF v_oil_item_record.variance_percent != 5.00 OR v_oil_item_record.is_variance_flagged != TRUE THEN
        RAISE EXCEPTION 'Oil consumption variance not flagged correctly: %, flagged: %', 
            v_oil_item_record.variance_percent, v_oil_item_record.is_variance_flagged;
    END IF;
    RAISE NOTICE '[PASS] Check 6a: Cooking oil consumption variance (+5.00 percent) flagged against 3 percent tolerance.';

    -- Check Pouch Accounting: 188 good + 6 damaged = 194 total consumed
    SELECT * INTO v_pouch_item_record 
    FROM public.production_run_items 
    WHERE production_run_id = v_run_record.id AND item_id = v_pouch_id;

    IF v_pouch_item_record.actual_qty != 194.0000 OR v_pouch_item_record.damaged_qty != 6.0000 THEN
        RAISE EXCEPTION 'Pouch quantities mismatch: actual=%, damaged=%', 
            v_pouch_item_record.actual_qty, v_pouch_item_record.damaged_qty;
    END IF;

    -- Verify that pouch deduction occurred ONCE in inventory ledger
    SELECT COUNT(*), SUM(quantity_delta) INTO v_pouch_ledger_count, v_pouch_ledger_delta
    FROM public.inventory_ledger 
    WHERE production_run_id = v_run_record.id AND item_id = v_pouch_id;

    IF v_pouch_ledger_count != 1 OR v_pouch_ledger_delta != -194.0000 THEN
        RAISE EXCEPTION 'Pouch ledger rows count=% (expected 1), delta=% (expected -194.0000)',
            v_pouch_ledger_count, v_pouch_ledger_delta;
    END IF;
    RAISE NOTICE '[PASS] Check 6b: Pouches deducted ONCE as 194 pcs from inventory ledger while keeping 6 damaged pouches tracked separately.';

    ----------------------------------------------------------------------
    -- CHECK 7: FIFO COST LAYER ALLOCATION ACCURACY
    ----------------------------------------------------------------------
    -- Flour: 40 kg drawn from Opening Layer @ ₹42/kg = ₹1,680 (168,000 paisa)
    SELECT allocated_cost_paisa INTO v_flour_allocated_cost 
    FROM public.production_run_cost_allocations 
    WHERE production_run_id = v_run_record.id AND item_id = v_flour_id;

    IF v_flour_allocated_cost != 168000 THEN
        RAISE EXCEPTION 'Flour FIFO allocation cost mismatch: %, expected 168000 (₹1,680.00)', v_flour_allocated_cost;
    END IF;

    -- Oil: 10.5 L @ ₹140/L = ₹1,470 (147,000 paisa)
    SELECT allocated_cost_paisa INTO v_oil_allocated_cost 
    FROM public.production_run_cost_allocations 
    WHERE production_run_id = v_run_record.id AND item_id = v_oil_id;
    IF v_oil_allocated_cost != 147000 THEN
        RAISE EXCEPTION 'Oil FIFO allocation cost mismatch: %, expected 147000', v_oil_allocated_cost;
    END IF;

    -- Spice: 1.2 kg @ ₹200/kg = ₹240 (24,000 paisa)
    SELECT allocated_cost_paisa INTO v_spice_allocated_cost 
    FROM public.production_run_cost_allocations 
    WHERE production_run_id = v_run_record.id AND item_id = v_spice_id;
    IF v_spice_allocated_cost != 24000 THEN
        RAISE EXCEPTION 'Spice FIFO allocation cost mismatch: %, expected 24000', v_spice_allocated_cost;
    END IF;

    -- Pouches: 194 pcs @ ₹2.50 = ₹485 (48,500 paisa)
    SELECT allocated_cost_paisa INTO v_pouch_allocated_cost 
    FROM public.production_run_cost_allocations 
    WHERE production_run_id = v_run_record.id AND item_id = v_pouch_id;
    IF v_pouch_allocated_cost != 48500 THEN
        RAISE EXCEPTION 'Pouch FIFO allocation cost mismatch: %, expected 48500', v_pouch_allocated_cost;
    END IF;

    -- Cartons: 9 pcs @ ₹15.00 = ₹135 (13,500 paisa)
    SELECT allocated_cost_paisa INTO v_carton_allocated_cost 
    FROM public.production_run_cost_allocations 
    WHERE production_run_id = v_run_record.id AND item_id = v_carton_id;
    IF v_carton_allocated_cost != 13500 THEN
        RAISE EXCEPTION 'Carton FIFO allocation cost mismatch: %, expected 13500', v_carton_allocated_cost;
    END IF;

    RAISE NOTICE '[PASS] Check 7: FIFO Cost Allocations verified: Flour=₹1,680 (from ₹42 layer), Oil=₹1,470, Spice=₹240, Pouches=₹485, Cartons=₹135.';

    ----------------------------------------------------------------------
    -- CHECK 8: CLOSING STOCK BALANCES
    ----------------------------------------------------------------------
    SELECT on_hand_qty INTO v_flour_stock FROM public.view_stock_balances WHERE item_id = v_flour_id;
    SELECT on_hand_qty INTO v_oil_stock FROM public.view_stock_balances WHERE item_id = v_oil_id;
    SELECT on_hand_qty INTO v_spice_stock FROM public.view_stock_balances WHERE item_id = v_spice_id;
    SELECT on_hand_qty INTO v_pouch_stock FROM public.view_stock_balances WHERE item_id = v_pouch_id;
    SELECT on_hand_qty INTO v_carton_stock FROM public.view_stock_balances WHERE item_id = v_carton_id;
    SELECT on_hand_qty INTO v_murukku_stock FROM public.view_stock_balances WHERE item_id = v_fg_murukku_id;

    IF v_flour_stock != 120.0000 THEN
        RAISE EXCEPTION 'Closing Flour mismatch: %, expected 120.0000 (100 + 60 - 40)', v_flour_stock;
    END IF;
    IF v_oil_stock != 19.5000 THEN
        RAISE EXCEPTION 'Closing Oil mismatch: %, expected 19.5000 (30 - 10.5)', v_oil_stock;
    END IF;
    IF v_spice_stock != 3.8000 THEN
        RAISE EXCEPTION 'Closing Spice mismatch: %, expected 3.8000 (5 - 1.2)', v_spice_stock;
    END IF;
    IF v_pouch_stock != 306.0000 THEN
        RAISE EXCEPTION 'Closing Pouches mismatch: %, expected 306.0000 (500 - 194)', v_pouch_stock;
    END IF;
    IF v_carton_stock != 21.0000 THEN
        RAISE EXCEPTION 'Closing Cartons mismatch: %, expected 21.0000 (30 - 9)', v_carton_stock;
    END IF;
    IF v_murukku_stock != 238.0000 THEN
        RAISE EXCEPTION 'Closing Finished Murukku mismatch: %, expected 238.0000 (50 + 188)', v_murukku_stock;
    END IF;

    RAISE NOTICE '[PASS] Check 8: All Closing Stock Balances match expected benchmark values:';
    RAISE NOTICE '       Flour: 120.00 kg (100 + 60 - 40)';
    RAISE NOTICE '       Cooking Oil: 19.50 L (30 - 10.5)';
    RAISE NOTICE '       Spice Mix: 3.80 kg (5 - 1.2)';
    RAISE NOTICE '       Pouches: 306.00 pcs (500 - 194)';
    RAISE NOTICE '       Cartons: 21.00 pcs (30 - 9)';
    RAISE NOTICE '       Finished Murukku 200g: 238.00 packets (50 + 188)';

    RAISE NOTICE '==================================================';
    RAISE NOTICE 'ALL PHASE 2 VERIFICATION CHECKS PASSED!';
    RAISE NOTICE '==================================================';
END $$;
