// Script: scripts/verify_ui_e2e_walkthrough.mjs
// Description: End-to-end benchmark walkthrough across all 5 authenticated roles via Supabase client
// Author: Engineering Team

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

function formatRupees(paisa) {
  const p = Number(paisa);
  return `₹${(p / 100).toFixed(2)}`;
}

async function runBenchmarkWalkthrough() {
  console.log('======================================================================');
  console.log('STARTING UI END-TO-END BENCHMARK WALKTHROUGH ACROSS 5 ROLES');
  console.log('======================================================================\n');

  // Client factory
  function makeClient() {
    return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false }
    });
  }

  // --------------------------------------------------------------------
  // STEP 1: PRODUCTION SUPERVISOR (Purchase & Batch Run)
  // --------------------------------------------------------------------
  console.log('--- STEP 1: PRODUCTION SUPERVISOR LOGS IN ---');
  const supervisorClient = makeClient();
  const { data: supAuth, error: supErr } = await supervisorClient.auth.signInWithPassword({
    email: 'supervisor@vibevault.local',
    password: 'Password123!',
  });
  if (supErr) throw new Error(`Supervisor login failed: ${supErr.message}`);
  console.log(`[PASS] Authenticated as Production Supervisor (${supAuth.user.email})`);

  // 1a. Vendor Purchase Entry: 60 kg Flour @ ₹45/kg
  console.log('\n--- 1a. Inward Purchase Entry: 60 kg Flour @ ₹45/kg ---');
  const { data: flourItem } = await supervisorClient.from('items').select('id').eq('code', 'RM-FLOUR').single();
  const { data: vendor } = await supervisorClient.from('vendors').select('id, name').single();

  const { data: purchRes, error: purchErr } = await supervisorClient.rpc('rpc_record_purchase', {
    p_vendor_id: vendor.id,
    p_vendor_invoice_no: 'INV-TAM-2024-0402',
    p_invoice_date: '2024-04-02',
    p_items: [
      {
        item_id: flourItem.id,
        quantity: 60.0,
        unit: 'KG',
        rate_paisa: 4500, // ₹45.00/kg
        gst_rate_percent: 5.0,
      }
    ]
  });
  if (purchErr) throw new Error(`Purchase failed: ${purchErr.message}`);
  console.log(`[PASS] Recorded Purchase Invoice INV-TAM-2024-0402:`);
  console.log(`       Taxable: ${formatRupees(purchRes.taxable_amount_paisa)} | Total: ${formatRupees(purchRes.total_amount_paisa)}`);

  // 1b. BOM Production Run Entry
  console.log('\n--- 1b. BOM Production Run Entry: Murukku 200g Standard Batch ---');
  const { data: bom } = await supervisorClient.from('bill_of_materials').select('id, expected_output_qty, tolerance_percent').single();
  const { data: oilItem } = await supervisorClient.from('items').select('id').eq('code', 'RM-OIL').single();
  const { data: spiceItem } = await supervisorClient.from('items').select('id').eq('code', 'RM-SPICE').single();

  const { data: prodRes, error: prodErr } = await supervisorClient.rpc('rpc_post_production_run', {
    p_bom_id: bom.id,
    p_run_date: '2024-04-05',
    p_inputs: [
      { item_id: flourItem.id, actual_qty: 40.0, unit: 'KG' },
      { item_id: oilItem.id, actual_qty: 10.5, unit: 'LITRE' },
      { item_id: spiceItem.id, actual_qty: 1.2, unit: 'KG' },
    ],
    p_output_qty: 188.0, // Benchmark: 188 good packets
    p_damaged_pouches: 6.0, // Benchmark: 6 damaged pouches
    p_cartons_used: 9.0, // Benchmark: 9 cartons
    p_labour_cost_paisa: 120000, // ₹1,200.00
    p_power_fuel_cost_paisa: 60000, // ₹600.00
  });
  if (prodErr) throw new Error(`Production run failed: ${prodErr.message}`);
  console.log(`[PASS] Posted Production Run ${prodRes.run_no}:`);
  console.log(`       Good Output: ${prodRes.actual_output_qty} pkts | Damaged Pouches: 6 pcs`);
  console.log(`       Yield Variance: ${prodRes.yield_variance_percent}% (Flagged: ${prodRes.is_yield_flagged})`);
  console.log(`       Total Batch Cost: ${formatRupees(prodRes.total_run_cost_paisa)} (${prodRes.total_run_cost_paisa} paise)`);
  console.log(`       Display Cost/Packet: ${formatRupees(prodRes.cost_per_packet_paisa)}/pkt`);

  // Verify stock after production: Opening 50 + Produced 188 = 238 pkts
  const { data: stockAfterProd } = await supervisorClient.from('view_stock_summary').select('*').eq('item_code', 'FG-MURUKKU-200G').single();
  console.log(`       Finished Goods Stock: On-Hand: ${stockAfterProd.on_hand_qty} | Available: ${stockAfterProd.available_qty}`);
  if (Number(stockAfterProd.on_hand_qty) !== 238) throw new Error(`Expected 238 on hand, got ${stockAfterProd.on_hand_qty}`);

  // --------------------------------------------------------------------
  // STEP 2: SALESMAN A (Order Booking & Offline Idempotency)
  // --------------------------------------------------------------------
  console.log('\n--- STEP 2: SALESMAN A LOGS IN (MOBILE FIELD ORDER) ---');
  const salesmanAClient = makeClient();
  const { data: salesAAuth, error: salesAErr } = await salesmanAClient.auth.signInWithPassword({
    email: 'salesman_a@vibevault.local',
    password: 'Password123!',
  });
  if (salesAErr) throw new Error(`Salesman A login failed: ${salesAErr.message}`);
  console.log(`[PASS] Authenticated as Salesman A (${salesAAuth.user.email})`);

  const { data: retailerA } = await salesmanAClient.from('customers').select('id, name, state_code').eq('name', 'Retailer A').single();
  const { data: murukkuItem } = await salesmanAClient.from('items').select('id, selling_price_paisa').eq('code', 'FG-MURUKKU-200G').single();

  const idempotencyKeyRetailerA = '550e8400-e29b-41d4-a716-446655440001';

  // 2a. Book Order
  const { data: orderRes, error: orderErr } = await salesmanAClient.rpc('rpc_submit_sales_order', {
    p_customer_id: retailerA.id,
    p_items: [
      {
        item_id: murukkuItem.id,
        quantity: 150.0,
        unit: 'PACKET',
      }
    ],
    p_idempotency_key: idempotencyKeyRetailerA,
    p_notes: 'Benchmark order for Retailer A',
  });
  if (orderErr) throw new Error(`Order submission failed: ${orderErr.message}`);
  console.log(`[PASS] Booked Sales Order ${orderRes.order_no}:`);
  console.log(`       Customer: Retailer A | Qty: 150 PACKET`);
  console.log(`       Taxable: ${formatRupees(orderRes.taxable_amount_paisa)} | Grand Total: ${formatRupees(orderRes.grand_total_paisa)}`);
  const retailerAOrderId = orderRes.order_id;

  // 2b. Test Idempotency (Offline Retry Simulation)
  console.log('\n--- 2b. Simulating Offline Re-submission with identical Idempotency Key ---');
  const { data: retryRes, error: retryErr } = await salesmanAClient.rpc('rpc_submit_sales_order', {
    p_customer_id: retailerA.id,
    p_items: [{ item_id: murukkuItem.id, quantity: 150.0, unit: 'PACKET' }],
    p_idempotency_key: idempotencyKeyRetailerA,
  });
  if (retryErr) throw new Error(`Retry failed: ${retryErr.message}`);
  if (!retryRes.is_duplicate || retryRes.order_id !== retailerAOrderId) {
    throw new Error(`Idempotency check failed: expected duplicate order ${retailerAOrderId}`);
  }
  console.log(`[PASS] Idempotency successfully intercepted duplicate re-submission! (is_duplicate: true)`);

  // --------------------------------------------------------------------
  // STEP 3: SALESMAN B (Distributor B in Karnataka)
  // --------------------------------------------------------------------
  console.log('\n--- STEP 3: SALESMAN B LOGS IN (DISTRIBUTOR B IN KARNATAKA) ---');
  const salesmanBClient = makeClient();
  const { data: salesBAuth } = await salesmanBClient.auth.signInWithPassword({
    email: 'salesman_b@vibevault.local',
    password: 'Password123!',
  });
  const { data: distributorB } = await salesmanBClient.from('customers').select('id, name').eq('name', 'Distributor B').single();

  const { data: distBOrderRes } = await salesmanBClient.rpc('rpc_submit_sales_order', {
    p_customer_id: distributorB.id,
    p_items: [{ item_id: murukkuItem.id, quantity: 200.0, unit: 'PACKET' }],
    p_idempotency_key: '550e8400-e29b-41d4-a716-446655440002',
    p_notes: 'Distributor B interstate order',
  });
  console.log(`[PASS] Booked Distributor B Order ${distBOrderRes.order_no} for 200 packets.`);
  const distributorBOrderId = distBOrderRes.order_id;

  // Verify Salesman Isolation (Salesman B cannot see Retailer A order)
  const { data: salesmanBOrders } = await salesmanBClient.from('sales_orders').select('id, order_no');
  const hasSalesmanAOrder = salesmanBOrders.some(o => o.id === retailerAOrderId);
  if (hasSalesmanAOrder) throw new Error('RLS Failure: Salesman B saw Salesman A order!');
  console.log(`[PASS] Salesman B RLS isolation verified: Salesman B only sees their own order.`);

  // --------------------------------------------------------------------
  // STEP 4: FACTORY ADMIN (Approvals, Shortage, Dispatch, Payment)
  // --------------------------------------------------------------------
  console.log('\n--- STEP 4: FACTORY ADMIN LOGS IN ---');
  const adminClient = makeClient();
  const { data: adminAuth, error: adminErr } = await adminClient.auth.signInWithPassword({
    email: 'admin@vibevault.local',
    password: 'Password123!',
  });
  if (adminErr) throw new Error(`Admin login failed: ${adminErr.message}`);
  console.log(`[PASS] Authenticated as Factory Admin (${adminAuth.user.email})`);

  // 4a. Approve Retailer A Order (150 pkts when 238 available)
  console.log('\n--- 4a. Admin Approves Retailer A Order (150 pkts) ---');
  const { data: appRes, error: appErr } = await adminClient.rpc('rpc_approve_and_invoice_sales_order', {
    p_order_id: retailerAOrderId,
  });
  if (appErr) throw new Error(`Approval failed: ${appErr.message}`);
  console.log(`[PASS] Approved Retailer A Order:`);
  console.log(`       Reserved: 150 pkts | Generated Invoice: ${appRes.invoice_no}`);
  console.log(`       Taxable: ${formatRupees(appRes.taxable_amount_paisa)} | CGST: ${formatRupees(appRes.cgst_amount_paisa)} | SGST: ${formatRupees(appRes.sgst_amount_paisa)} | Total: ${formatRupees(appRes.total_amount_paisa)}`);
  const retailerAInvoiceId = appRes.invoice_id;

  // Check stock after Retailer A reservation:
  // On-hand remains 238, Reserved = 150, Available = 88 pkts
  const { data: stockAfterRes } = await adminClient.from('view_stock_summary').select('*').eq('item_code', 'FG-MURUKKU-200G').single();
  console.log(`       Stock State: On-Hand: ${stockAfterRes.on_hand_qty} | Reserved: ${stockAfterRes.reserved_qty} | Available: ${stockAfterRes.available_qty}`);
  if (Number(stockAfterRes.available_qty) !== 88) throw new Error(`Expected 88 available pkts, got ${stockAfterRes.available_qty}`);

  // 4b. Evaluate Distributor B Order (200 pkts requested vs 88 available -> Shortage of 112 pkts)
  console.log('\n--- 4b. Admin Evaluates Distributor B Order (Shortage Handling) ---');
  const { data: distBAppRes, error: distBAppErr } = await adminClient.rpc('rpc_approve_and_invoice_sales_order', {
    p_order_id: distributorBOrderId,
  });
  if (distBAppErr) throw new Error(`Distributor B approval evaluation failed: ${distBAppErr.message}`);
  console.log(`[PASS] Distributor B Shortage Evaluated Cleanly:`);
  console.log(`       Status: ${distBAppRes.status}`);
  console.log(`       Shortage: ${distBAppRes.shortage_qty} pkts`);
  console.log(`       Message: ${distBAppRes.message}`);
  if (distBAppRes.status !== 'PENDING_STOCK' || Number(distBAppRes.shortage_qty) !== 112) {
    throw new Error('Shortage evaluation did not record PENDING_STOCK or correct shortage amount!');
  }

  // 4c. Dispatch Retailer A Invoice (Atomic stock reduction)
  console.log('\n--- 4c. Confirm Dispatch for Retailer A Invoice ---');
  const { data: dispRes, error: dispErr } = await adminClient.rpc('rpc_dispatch_sales_invoice', {
    p_invoice_id: retailerAInvoiceId,
  });
  if (dispErr) throw new Error(`Dispatch failed: ${dispErr.message}`);
  console.log(`[PASS] Dispatched Invoice ${dispRes.invoice_no}:`);
  console.log(`       Dispatched At: ${dispRes.dispatched_at}`);
  console.log(`       Total COGS Allocated: ${formatRupees(dispRes.total_cogs_paisa)} (${dispRes.total_cogs_paisa} paise)`);
  console.log(`       Message: ${dispRes.message}`);

  // 4d. Record Payment from Retailer A: ₹4,000.00 (400,000 paise)
  console.log('\n--- 4d. Record Customer Payment: ₹4,000.00 via NEFT ---');
  const { data: payRes, error: payErr } = await adminClient.rpc('rpc_record_customer_payment', {
    p_customer_id: retailerA.id,
    p_invoice_id: retailerAInvoiceId,
    p_payment_date: '2024-04-12',
    p_amount_paisa: 400000, // ₹4,000.00
    p_payment_mode: 'NEFT',
    p_reference_no: 'UTR-BENCHMARK-001',
  });
  if (payErr) throw new Error(`Payment failed: ${payErr.message}`);
  console.log(`[PASS] Recorded Payment of ${formatRupees(payRes.amount_paid_paisa)}:`);
  console.log(`       Total Invoiced: ${formatRupees(payRes.total_invoiced_paisa)}`);
  console.log(`       Total Credited: ${formatRupees(payRes.total_credited_paisa)}`);
  console.log(`       Total Paid: ${formatRupees(payRes.total_paid_paisa)}`);
  console.log(`       Remaining Outstanding Balance: ${formatRupees(payRes.outstanding_balance_paisa)}`);

  // --------------------------------------------------------------------
  // STEP 5: RIGOROUS BENCHMARK STATE VERIFICATION
  // --------------------------------------------------------------------
  console.log('\n======================================================================');
  console.log('STEP 5: RIGOROUS VERIFICATION OF CORE BENCHMARK STATE');
  console.log('======================================================================');

  const { data: finalStock } = await adminClient.from('view_stock_summary').select('*').eq('item_code', 'FG-MURUKKU-200G').single();
  const { data: finalAging } = await adminClient.from('view_customer_receivables_aging').select('*').eq('customer_id', retailerA.id).single();

  console.log(`[BENCHMARK RESULT 1] Finished Murukku On-Hand:    ${finalStock.on_hand_qty} packets (Expected: 88.00)`);
  console.log(`[BENCHMARK RESULT 2] Finished Murukku Available:  ${finalStock.available_qty} packets (Expected: 88.00)`);
  console.log(`[BENCHMARK RESULT 3] Retailer A Outstanding:      ${formatRupees(finalAging.outstanding_balance_paisa)} (Expected: ₹3,875.00)`);

  if (Number(finalStock.on_hand_qty) !== 88 || Number(finalStock.available_qty) !== 88) {
    throw new Error(`Inventory verification failed! Expected 88 pkts on hand/available, got ${finalStock.on_hand_qty}`);
  }
  if (Number(finalAging.outstanding_balance_paisa) !== 387500) {
    throw new Error(`Receivables verification failed! Expected 387,500 paise, got ${finalAging.outstanding_balance_paisa}`);
  }

  // --------------------------------------------------------------------
  // STEP 6: ACCOUNTANT INSPECTION & READ-ONLY ENFORCEMENT
  // --------------------------------------------------------------------
  console.log('\n--- STEP 6: AUDITOR & ACCOUNTANT LOGS IN ---');
  const accountantClient = makeClient();
  const { data: accAuth } = await accountantClient.auth.signInWithPassword({
    email: 'accountant@vibevault.local',
    password: 'Password123!',
  });
  console.log(`[PASS] Authenticated as Auditor & Accountant (${accAuth.user.email})`);

  // Verify reporting views
  const { data: salesReg } = await accountantClient.from('view_sales_register_ist').select('*');
  console.log(`[PASS] Accountant read Sales Register: ${salesReg.length} posted invoice(s) found.`);

  const { data: purchReg } = await accountantClient.from('view_purchase_register_ist').select('*');
  console.log(`[PASS] Accountant read Purchase Register: ${purchReg.length} inward purchase(s) found.`);

  // Test Accountant Read-Only enforcement (RLS blocks insert)
  console.log('\n--- 6b. Testing Accountant Read-Only Enforcement ---');
  const { error: mutErr } = await accountantClient.from('credit_notes').insert({
    credit_note_no: 'CN-HACK',
    sales_invoice_id: retailerAInvoiceId,
    customer_id: retailerA.id,
    reason: 'Unauthorized Accountant Write Attempt',
    taxable_amount_paisa: 100,
    total_amount_paisa: 100,
  });
  if (!mutErr) throw new Error('Security Breach: Accountant was able to insert into credit_notes!');
  console.log(`[PASS] RLS successfully blocked direct INSERT by Accountant into credit_notes: "${mutErr.message}"`);

  console.log('\n======================================================================');
  console.log('ALL UI END-TO-END BENCHMARK & ROLE VERIFICATION CHECKS PASSED!');
  console.log('======================================================================\n');
}

runBenchmarkWalkthrough().catch(err => {
  console.error('\n[FATAL ERROR IN WALKTHROUGH]', err);
  process.exit(1);
});
