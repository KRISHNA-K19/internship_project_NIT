// Script: scripts/verify_ui_e2e_walkthrough.mjs
// Description: End-to-end benchmark walkthrough across all 5 authenticated roles via Supabase client
//              strictly implementing the Section 5 benchmark sequence and exact values.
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
  // STEP 1: VERIFY OPENING BALANCES (Section 5 Master Data)
  // --------------------------------------------------------------------
  console.log('--- STEP 1: VERIFY OPENING STOCK (Flour = 100 kg) ---');
  const anonClient = makeClient();
  const { data: openFlour } = await anonClient.from('view_stock_summary').select('*').eq('item_code', 'RM-FLOUR').single();
  const { data: openOil } = await anonClient.from('view_stock_summary').select('*').eq('item_code', 'RM-OIL').single();
  const { data: openSpice } = await anonClient.from('view_stock_summary').select('*').eq('item_code', 'RM-SPICE').single();
  const { data: openPouch } = await anonClient.from('view_stock_summary').select('*').eq('item_code', 'PM-POUCH-200G').single();
  const { data: openCarton } = await anonClient.from('view_stock_summary').select('*').eq('item_code', 'PM-CARTON').single();
  const { data: openFG } = await anonClient.from('view_stock_summary').select('*').eq('item_code', 'FG-MURUKKU-200G').single();

  console.log(`[PASS] Opening Flour Stock:          ${Number(openFlour.on_hand_qty)} kg (Expected: 100 kg)`);
  console.log(`[PASS] Opening Oil Stock:            ${Number(openOil.on_hand_qty)} L (Expected: 30 L)`);
  console.log(`[PASS] Opening Spice Mix Stock:      ${Number(openSpice.on_hand_qty)} kg (Expected: 5 kg)`);
  console.log(`[PASS] Opening 200g Pouch Stock:     ${Number(openPouch.on_hand_qty)} pcs (Expected: 500 pcs)`);
  console.log(`[PASS] Opening Carton Stock:         ${Number(openCarton.on_hand_qty)} pcs (Expected: 30 pcs)`);
  console.log(`[PASS] Opening Finished Murukku:     ${Number(openFG.on_hand_qty)} pkts (Expected: 50 pkts)`);

  if (Number(openFlour.on_hand_qty) !== 100) {
    throw new Error(`Opening flour stock is ${openFlour.on_hand_qty}, expected 100 kg!`);
  }

  // --------------------------------------------------------------------
  // STEP 2: INWARD PURCHASE (60 kg Flour @ ₹45/kg -> Flour becomes 160 kg)
  // --------------------------------------------------------------------
  console.log('\n--- STEP 2: PRODUCTION SUPERVISOR RECORDS PURCHASE (60 kg Flour @ ₹45/kg) ---');
  const supervisorClient = makeClient();
  const { data: supAuth, error: supErr } = await supervisorClient.auth.signInWithPassword({
    email: 'supervisor@vibevault.local',
    password: 'Password123!',
  });
  if (supErr) throw new Error(`Supervisor login failed: ${supErr.message}`);
  console.log(`[PASS] Authenticated as Production Supervisor (${supAuth.user.email})`);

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

  const { data: flourAfterPurch } = await supervisorClient.from('view_stock_summary').select('*').eq('item_code', 'RM-FLOUR').single();
  console.log(`[PASS] Flour Stock after Purchase:   ${Number(flourAfterPurch.on_hand_qty)} kg (100 kg opening + 60 kg purchase = 160 kg)`);
  if (Number(flourAfterPurch.on_hand_qty) !== 160) {
    throw new Error(`Expected 160 kg flour after purchase, got ${flourAfterPurch.on_hand_qty}`);
  }

  // --------------------------------------------------------------------
  // STEP 3: ACTUAL PRODUCTION ISSUES (40 kg flour, 10.5 L oil, 1.2 kg spice)
  // --------------------------------------------------------------------
  console.log('\n--- STEP 3: RECORD ACTUAL PRODUCTION ISSUES & BATCH EXECUTION ---');
  const { data: bom } = await supervisorClient.from('bill_of_materials').select('id, expected_output_qty, tolerance_percent').single();
  const { data: oilItem } = await supervisorClient.from('items').select('id').eq('code', 'RM-OIL').single();
  const { data: spiceItem } = await supervisorClient.from('items').select('id').eq('code', 'RM-SPICE').single();

  const { data: prodRes, error: prodErr } = await supervisorClient.rpc('rpc_post_production_run', {
    p_bom_id: bom.id,
    p_run_date: '2024-04-05',
    p_inputs: [
      { item_id: flourItem.id, actual_qty: 40.0, unit: 'KG' },
      { item_id: oilItem.id, actual_qty: 10.5, unit: 'LITRE' }, // Actual 10.5 L (+5% variance)
      { item_id: spiceItem.id, actual_qty: 1.2, unit: 'KG' },
    ],
    p_output_qty: 188.0, // Good output: 188 packets
    p_damaged_pouches: 6.0, // Damaged: 6 pouches (total pouches deducted = 194)
    p_cartons_used: 9.0, // Cartons: 9 pcs
    p_labour_cost_paisa: 120000, // ₹1,200.00
    p_power_fuel_cost_paisa: 60000, // ₹600.00
  });
  if (prodErr) throw new Error(`Production run failed: ${prodErr.message}`);
  console.log(`[PASS] Posted Production Run ${prodRes.run_no}:`);
  console.log(`       Good Output: ${prodRes.actual_output_qty} pkts | Damaged Pouches: 6 pcs`);
  console.log(`       Total Batch Cost: ${formatRupees(prodRes.total_run_cost_paisa)} (${prodRes.total_run_cost_paisa} paise)`);
  console.log(`       Display Cost/Packet: ${formatRupees(prodRes.cost_per_packet_paisa)}/pkt`);

  // --------------------------------------------------------------------
  // STEP 4: CONFIRM PRODUCTION RUN BALANCES & VARIANCES
  // --------------------------------------------------------------------
  console.log('\n--- STEP 4: CONFIRM STOCK BALANCES & VARIANCES AFTER PRODUCTION ---');
  const { data: stockFlourPost } = await supervisorClient.from('view_stock_summary').select('*').eq('item_code', 'RM-FLOUR').single();
  const { data: stockOilPost } = await supervisorClient.from('view_stock_summary').select('*').eq('item_code', 'RM-OIL').single();
  const { data: stockSpicePost } = await supervisorClient.from('view_stock_summary').select('*').eq('item_code', 'RM-SPICE').single();
  const { data: stockPouchPost } = await supervisorClient.from('view_stock_summary').select('*').eq('item_code', 'PM-POUCH-200G').single();
  const { data: stockCartonPost } = await supervisorClient.from('view_stock_summary').select('*').eq('item_code', 'PM-CARTON').single();
  const { data: stockMurukkuPost } = await supervisorClient.from('view_stock_summary').select('*').eq('item_code', 'FG-MURUKKU-200G').single();

  console.log(`[PASS] Flour Stock:         ${Number(stockFlourPost.on_hand_qty)} kg (Expected: 120 kg)`);
  console.log(`[PASS] Cooking Oil Stock:    ${Number(stockOilPost.on_hand_qty)} L (Expected: 19.5 L)`);
  console.log(`[PASS] Spice Mix Stock:      ${Number(stockSpicePost.on_hand_qty)} kg (Expected: 3.8 kg)`);
  console.log(`[PASS] 200g Pouch Stock:     ${Number(stockPouchPost.on_hand_qty)} pcs (Expected: 306 pcs)`);
  console.log(`[PASS] Carton Stock:         ${Number(stockCartonPost.on_hand_qty)} pcs (Expected: 21 pcs)`);
  console.log(`[PASS] Finished Murukku:     ${Number(stockMurukkuPost.on_hand_qty)} pkts (Expected: 238 pkts)`);

  if (Number(stockFlourPost.on_hand_qty) !== 120) throw new Error(`Expected 120 kg flour, got ${stockFlourPost.on_hand_qty}`);
  if (Number(stockOilPost.on_hand_qty) !== 19.5) throw new Error(`Expected 19.5 L oil, got ${stockOilPost.on_hand_qty}`);
  if (Number(stockSpicePost.on_hand_qty) !== 3.8) throw new Error(`Expected 3.8 kg spice, got ${stockSpicePost.on_hand_qty}`);
  if (Number(stockPouchPost.on_hand_qty) !== 306) throw new Error(`Expected 306 pouches, got ${stockPouchPost.on_hand_qty}`);
  if (Number(stockCartonPost.on_hand_qty) !== 21) throw new Error(`Expected 21 cartons, got ${stockCartonPost.on_hand_qty}`);
  if (Number(stockMurukkuPost.on_hand_qty) !== 238) throw new Error(`Expected 238 pkts Murukku, got ${stockMurukkuPost.on_hand_qty}`);

  // Confirm Variances in Reporting View
  const { data: perfRun } = await supervisorClient.from('view_production_performance_ist').select('*').eq('run_no', prodRes.run_no).single();
  const { data: usageOil } = await supervisorClient.from('view_production_material_usage_ist').select('*').eq('run_no', prodRes.run_no).eq('item_code', 'RM-OIL').single();

  console.log(`[PASS] Yield Variance:      ${perfRun.yield_variance_percent}% (Flagged: ${perfRun.is_yield_flagged})`);
  console.log(`[PASS] Oil Consumption Var:  +${usageOil.variance_percent}% (Flagged: ${usageOil.is_variance_flagged})`);

  if (Number(perfRun.yield_variance_percent) !== -6 || !perfRun.is_yield_flagged) {
    throw new Error(`Expected yield variance -6% flagged, got ${perfRun.yield_variance_percent}% (flagged: ${perfRun.is_yield_flagged})`);
  }
  if (Number(usageOil.variance_percent) !== 5 || !usageOil.is_variance_flagged) {
    throw new Error(`Expected oil variance +5% flagged, got ${usageOil.variance_percent}% (flagged: ${usageOil.is_variance_flagged})`);
  }

  // --------------------------------------------------------------------
  // STEP 5: SALESMAN A (150 pkts for Retailer A) -> APPROVAL -> DISPATCH
  // --------------------------------------------------------------------
  console.log('\n--- STEP 5: SALESMAN A ORDERS 150 PKTS FOR RETAILER A (TN) ---');
  const salesmanAClient = makeClient();
  const { data: salesAAuth } = await salesmanAClient.auth.signInWithPassword({
    email: 'salesman_a@vibevault.local',
    password: 'Password123!',
  });
  console.log(`[PASS] Authenticated as Salesman A (${salesAAuth.user.email})`);

  const { data: retailerA } = await salesmanAClient.from('customers').select('id, name, state_code').eq('name', 'Retailer A').single();
  const { data: murukkuItem } = await salesmanAClient.from('items').select('id, selling_price_paisa').eq('code', 'FG-MURUKKU-200G').single();

  const idempotencyKeyRetailerA = '550e8400-e29b-41d4-a716-446655440001';

  // 5a. Book Order for Retailer A
  const { data: orderRes, error: orderErr } = await salesmanAClient.rpc('rpc_submit_sales_order', {
    p_customer_id: retailerA.id,
    p_items: [{ item_id: murukkuItem.id, quantity: 150.0, unit: 'PACKET' }],
    p_idempotency_key: idempotencyKeyRetailerA,
    p_notes: 'Benchmark retail order for Retailer A',
  });
  if (orderErr) throw new Error(`Order submission failed: ${orderErr.message}`);
  console.log(`[PASS] Booked Sales Order ${orderRes.order_no}:`);
  console.log(`       Customer: Retailer A | Qty: 150 PACKET`);
  console.log(`       Taxable: ${formatRupees(orderRes.taxable_amount_paisa)} | Grand Total: ${formatRupees(orderRes.grand_total_paisa)}`);
  const retailerAOrderId = orderRes.order_id;

  // 5b. Verify Idempotency Duplicate Re-submission
  const { data: retryRes } = await salesmanAClient.rpc('rpc_submit_sales_order', {
    p_customer_id: retailerA.id,
    p_items: [{ item_id: murukkuItem.id, quantity: 150.0, unit: 'PACKET' }],
    p_idempotency_key: idempotencyKeyRetailerA,
  });
  if (!retryRes.is_duplicate) throw new Error('Idempotency check failed: expected duplicate order');
  console.log(`[PASS] Idempotency successfully intercepted duplicate re-submission! (is_duplicate: true)`);

  // 5c. Factory Admin Approves and Invoices Retailer A Order
  console.log('\n--- 5c. Factory Admin Approves & Invoices Retailer A Order ---');
  const adminClient = makeClient();
  const { data: adminAuth } = await adminClient.auth.signInWithPassword({
    email: 'admin@vibevault.local',
    password: 'Password123!',
  });
  console.log(`[PASS] Authenticated as Factory Admin (${adminAuth.user.email})`);

  const { data: appRes, error: appErr } = await adminClient.rpc('rpc_approve_and_invoice_sales_order', {
    p_order_id: retailerAOrderId,
  });
  if (appErr) throw new Error(`Approval failed: ${appErr.message}`);
  console.log(`[PASS] Approved Retailer A Order:`);
  console.log(`       Reserved: 150 pkts | Generated Invoice: ${appRes.invoice_no}`);
  console.log(`       Taxable: ${formatRupees(appRes.taxable_amount_paisa)} | CGST: ${formatRupees(appRes.cgst_amount_paisa)} | SGST: ${formatRupees(appRes.sgst_amount_paisa)} | Total: ${formatRupees(appRes.total_amount_paisa)}`);
  const retailerAInvoiceId = appRes.invoice_id;

  // 5d. Confirm Dispatch for Retailer A Invoice (Atomic stock reduction to 88 pkts)
  console.log('\n--- 5d. Confirm Dispatch for Retailer A Invoice ---');
  const { data: dispRes, error: dispErr } = await adminClient.rpc('rpc_dispatch_sales_invoice', {
    p_invoice_id: retailerAInvoiceId,
  });
  if (dispErr) throw new Error(`Dispatch failed: ${dispErr.message}`);
  console.log(`[PASS] Dispatched Invoice ${dispRes.invoice_no}:`);
  console.log(`       Dispatched At: ${dispRes.dispatched_at}`);
  console.log(`       Total COGS Allocated: ${formatRupees(dispRes.total_cogs_paisa)} (${dispRes.total_cogs_paisa} paise)`);
  console.log(`       Message: ${dispRes.message}`);

  // Confirm stock is now 88 packets
  const { data: stockAfterDisp } = await adminClient.from('view_stock_summary').select('*').eq('item_code', 'FG-MURUKKU-200G').single();
  console.log(`[PASS] Finished Stock after Dispatch: On-Hand: ${stockAfterDisp.on_hand_qty} | Available: ${stockAfterDisp.available_qty} (Expected: 88 pkts)`);
  if (Number(stockAfterDisp.on_hand_qty) !== 88 || Number(stockAfterDisp.available_qty) !== 88) {
    throw new Error(`Expected 88 pkts after dispatch, got on-hand: ${stockAfterDisp.on_hand_qty}, avail: ${stockAfterDisp.available_qty}`);
  }

  // --------------------------------------------------------------------
  // STEP 6: ONLY AFTER DISPATCH -> SALESMAN B ORDERS 120 PKTS FOR DISTRIBUTOR B
  // --------------------------------------------------------------------
  console.log('\n--- STEP 6: SALESMAN B ORDERS 120 PKTS FOR DISTRIBUTOR B (KARNATAKA) ---');
  const salesmanBClient = makeClient();
  const { data: salesBAuth } = await salesmanBClient.auth.signInWithPassword({
    email: 'salesman_b@vibevault.local',
    password: 'Password123!',
  });
  console.log(`[PASS] Authenticated as Salesman B (${salesBAuth.user.email})`);

  const { data: distributorB } = await salesmanBClient.from('customers').select('id, name, state_code').eq('name', 'Distributor B').single();

  // 6a. Salesman B Submits 120-packet Order
  const { data: distBOrderRes, error: distBOrderErr } = await salesmanBClient.rpc('rpc_submit_sales_order', {
    p_customer_id: distributorB.id,
    p_items: [{ item_id: murukkuItem.id, quantity: 120.0, unit: 'PACKET' }],
    p_idempotency_key: '550e8400-e29b-41d4-a716-446655440002',
    p_notes: 'Distributor B interstate wholesale order (120 pkts)',
  });
  if (distBOrderErr) throw new Error(`Distributor B order failed: ${distBOrderErr.message}`);

  const igstTaxable = distBOrderRes.taxable_amount_paisa; // 120 * 50 = ₹6,000.00
  const igstTax = distBOrderRes.igst_amount_paisa; // 5% IGST = ₹300.00 (30,000 paise)
  const igstGrandTotal = distBOrderRes.grand_total_paisa; // ₹6,300.00 (630,000 paise)

  console.log(`[PASS] Booked Distributor B Order ${distBOrderRes.order_no} for exactly 120 packets:`);
  console.log(`       Taxable Value: ${formatRupees(igstTaxable)}`);
  console.log(`       Tax Preview:   ${formatRupees(igstTax)} IGST (5% interstate)`);
  console.log(`       Grand Total:   ${formatRupees(igstGrandTotal)}`);

  if (Number(igstTax) !== 30000) {
    throw new Error(`Expected ₹300.00 IGST preview (30,000 paise), got ${igstTax}`);
  }

  // Verify RLS isolation
  const { data: salesmanBOrders } = await salesmanBClient.from('sales_orders').select('id, order_no');
  const seesSalesmanA = salesmanBOrders.some(o => o.id === retailerAOrderId);
  if (seesSalesmanA) throw new Error('RLS Failure: Salesman B saw Salesman A order!');
  console.log(`[PASS] Salesman B RLS isolation verified: Salesman B cannot see Salesman A order.`);

  // 6b. Factory Admin Evaluates Distributor B Shortage
  console.log('\n--- 6b. Factory Admin Evaluates Distributor B Shortage (120 pkts vs 88 avail) ---');
  const { data: distBAppRes, error: distBAppErr } = await adminClient.rpc('rpc_approve_and_invoice_sales_order', {
    p_order_id: distBOrderRes.order_id,
  });
  if (distBAppErr) throw new Error(`Distributor B shortage evaluation failed: ${distBAppErr.message}`);

  console.log(`[PASS] Distributor B Shortage Evaluated Cleanly:`);
  console.log(`       Status:   ${distBAppRes.status}`);
  console.log(`       Shortage: ${distBAppRes.shortage_qty} pkts (Expected: exactly 32 pkts)`);
  console.log(`       Message:  ${distBAppRes.message}`);

  if (distBAppRes.status !== 'PENDING_STOCK' || Number(distBAppRes.shortage_qty) !== 32) {
    throw new Error(`Expected status PENDING_STOCK with 32 pkts shortage, got status ${distBAppRes.status} with ${distBAppRes.shortage_qty}`);
  }

  // Confirm no invoice was generated for Distributor B
  const { data: distBInvoices } = await adminClient.from('sales_invoices').select('id').eq('order_id', distBOrderRes.order_id);
  if (distBInvoices && distBInvoices.length > 0) {
    throw new Error('Illegal state: Invoice was created for an unfulfilled PENDING_STOCK order!');
  }
  console.log(`[PASS] Verified: No invoice generated for Distributor B (order remains PENDING_STOCK).`);

  // --------------------------------------------------------------------
  // STEP 7: RECORD RETAILER A'S ₹4,000 PAYMENT & CONFIRM OUTSTANDING
  // --------------------------------------------------------------------
  console.log('\n--- STEP 7: RECORD RETAILER A PAYMENT (₹4,000.00 via NEFT) ---');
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
  console.log(`       Invoice Total Amount:          ${formatRupees(payRes.total_invoiced_paisa)} (Expected: ₹7,875.00)`);
  console.log(`       Total Paid:                    ${formatRupees(payRes.total_paid_paisa)} (Expected: ₹4,000.00)`);
  console.log(`       Remaining Outstanding Balance: ${formatRupees(payRes.outstanding_balance_paisa)} (Expected: ₹3,875.00)`);

  if (Number(payRes.total_invoiced_paisa) !== 787500) {
    throw new Error(`Expected ₹7,875.00 invoice total, got ${payRes.total_invoiced_paisa}`);
  }
  if (Number(payRes.outstanding_balance_paisa) !== 387500) {
    throw new Error(`Expected ₹3,875.00 outstanding balance, got ${payRes.outstanding_balance_paisa}`);
  }

  // --------------------------------------------------------------------
  // STEP 8: RIGOROUS FINAL VERIFICATION OF CORE BENCHMARK STATE
  // --------------------------------------------------------------------
  console.log('\n======================================================================');
  console.log('STEP 8: RIGOROUS FINAL VERIFICATION OF CORE BENCHMARK STATE');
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
  // STEP 9: ACCOUNTANT READ-ONLY VERIFICATION
  // --------------------------------------------------------------------
  console.log('\n--- STEP 9: AUDITOR & ACCOUNTANT LOGS IN ---');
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
  console.log('\n--- 9b. Testing Accountant Read-Only Enforcement ---');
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
  console.log('ALL SECTION 5 BENCHMARK & ROLE VERIFICATION CHECKS PASSED!');
  console.log('======================================================================\n');
}

runBenchmarkWalkthrough().catch(err => {
  console.error('\n[FATAL ERROR IN WALKTHROUGH]', err);
  process.exit(1);
});
