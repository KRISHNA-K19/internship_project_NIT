// Script: scripts/verify_benchmark_regression.mjs
// Description: Comprehensive regression test for Phase 5 Shortage & Invoicing Rules.
//              Enforces DB-level locks, triggers, RPC guards, and exact Section 5 balances.
// Author: Engineering Team

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

function formatRupees(paisa) {
  const p = Number(paisa);
  return `₹${(p / 100).toFixed(2)}`;
}

function makeClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false }
  });
}

async function runRegressionSuite() {
  console.log('======================================================================');
  console.log('STARTING RIGOROUS BENCHMARK & SHORTAGE REGRESSION TEST SUITE');
  console.log('======================================================================\n');

  // STEP 1: VERIFY INITIAL OPENING BALANCES
  console.log('--- 1. VERIFY OPENING STOCK (Flour = 100 kg, Murukku = 50 pkts) ---');
  const anonClient = makeClient();
  const { data: openFlour } = await anonClient.from('view_stock_summary').select('*').eq('item_code', 'RM-FLOUR').single();
  const { data: openMurukku } = await anonClient.from('view_stock_summary').select('*').eq('item_code', 'FG-MURUKKU-200G').single();

  console.log(`[PASS] Opening Flour:   ${openFlour.on_hand_qty} kg (Expected: 100 kg)`);
  console.log(`[PASS] Opening Murukku: ${openMurukku.on_hand_qty} pkts (Expected: 50 pkts)`);
  if (Number(openFlour.on_hand_qty) !== 100 || Number(openMurukku.on_hand_qty) !== 50) {
    throw new Error('Opening stock mismatch!');
  }

  // STEP 2: INWARD PURCHASE (60 kg Flour @ ₹45/kg -> Flour becomes 160 kg)
  console.log('\n--- 2. INWARD PURCHASE OF 60 KG FLOUR @ ₹45/KG ---');
  const supClient = makeClient();
  await supClient.auth.signInWithPassword({
    email: 'supervisor@vibevault.local',
    password: 'Password123!',
  });
  const { data: flourItem } = await supClient.from('items').select('id').eq('code', 'RM-FLOUR').single();
  const { data: vendor } = await supClient.from('vendors').select('id, name').single();

  const { data: purchRes, error: purchErr } = await supClient.rpc('rpc_record_purchase', {
    p_vendor_id: vendor.id,
    p_vendor_invoice_no: 'INV-REG-2024-0402',
    p_invoice_date: '2024-04-02',
    p_items: [{ item_id: flourItem.id, quantity: 60.0, unit: 'KG', rate_paisa: 4500, gst_rate_percent: 5.0 }],
    p_idempotency_key: '550e8400-e29b-41d4-a716-446655440001',
  });
  if (purchErr) throw new Error(`Purchase failed: ${purchErr.message}`);
  
  const { data: flourAfterPurch } = await supClient.from('view_stock_summary').select('*').eq('item_code', 'RM-FLOUR').single();
  console.log(`[PASS] Flour Stock after Purchase: ${flourAfterPurch.on_hand_qty} kg (Expected: 160 kg)`);
  if (Number(flourAfterPurch.on_hand_qty) !== 160) {
    throw new Error(`Flour stock is ${flourAfterPurch.on_hand_qty}, expected 160`);
  }

  // Test Purchase Idempotency: Repeat submission must return existing invoice without duplicating stock
  const { data: purchDupRes, error: purchDupErr } = await supClient.rpc('rpc_record_purchase', {
    p_vendor_id: vendor.id,
    p_vendor_invoice_no: 'INV-REG-2024-0402',
    p_invoice_date: '2024-04-02',
    p_items: [{ item_id: flourItem.id, quantity: 60.0, unit: 'KG', rate_paisa: 4500, gst_rate_percent: 5.0 }],
    p_idempotency_key: '550e8400-e29b-41d4-a716-446655440001',
  });
  if (purchDupErr) throw new Error(`Idempotent purchase retry failed: ${purchDupErr.message}`);
  if (!purchDupRes.is_duplicate) throw new Error(`Expected is_duplicate: true on repeat purchase!`);
  console.log(`[PASS] Purchase Idempotency Verified: repeat call returned existing invoice without increasing stock.`);

  // Test Negative: Attempt to purchase Finished Goods must fail
  const { data: fgMurukkuItem } = await supClient.from('items').select('id').eq('code', 'FG-MURUKKU-200G').single();
  const { error: fgPurchErr } = await supClient.rpc('rpc_record_purchase', {
    p_vendor_id: vendor.id,
    p_vendor_invoice_no: 'INV-ILLEGAL-FG-001',
    p_invoice_date: '2024-04-02',
    p_items: [{ item_id: fgMurukkuItem.id, quantity: 10.0, unit: 'PACKET', rate_paisa: 3000, gst_rate_percent: 5.0 }]
  });
  if (!fgPurchErr || !fgPurchErr.message.includes('Cannot purchase finished good')) {
    throw new Error(`Finished goods purchase was not blocked! Error: ${fgPurchErr?.message}`);
  }
  console.log(`[PASS] Purchase Validation Verified: Finished goods cannot be purchased.`);

  // STEP 3: PRODUCTION RUN (40 kg flour, 10.5 L oil, 1.2 kg spice -> 188 pkts good, 6 damaged pouches, 9 cartons)
  console.log('\n--- 3. PRODUCTION RUN: 40 kg Flour, 10.5 L Oil, 1.2 kg Spice ---');
  const { data: bom } = await supClient.from('bill_of_materials').select('id').single();
  const { data: oilItem } = await supClient.from('items').select('id').eq('code', 'RM-OIL').single();
  const { data: spiceItem } = await supClient.from('items').select('id').eq('code', 'RM-SPICE').single();

  const { data: prodRes, error: prodErr } = await supClient.rpc('rpc_post_production_run', {
    p_bom_id: bom.id,
    p_run_date: '2024-04-05',
    p_inputs: [
      { item_id: flourItem.id, actual_qty: 40.0, unit: 'KG' },
      { item_id: oilItem.id, actual_qty: 10.5, unit: 'LITRE' },
      { item_id: spiceItem.id, actual_qty: 1.2, unit: 'KG' },
    ],
    p_output_qty: 188.0,
    p_damaged_pouches: 6.0,
    p_cartons_used: 9.0,
    p_labour_cost_paisa: 120000,
    p_power_fuel_cost_paisa: 60000,
    p_idempotency_key: '550e8400-e29b-41d4-a716-446655440002',
  });
  if (prodErr) throw new Error(`Production run failed: ${prodErr.message}`);

  // Test Production Run Idempotency: Repeat submission must return existing run without duplicating 188 packets
  const { data: prodDupRes, error: prodDupErr } = await supClient.rpc('rpc_post_production_run', {
    p_bom_id: bom.id,
    p_run_date: '2024-04-05',
    p_inputs: [
      { item_id: flourItem.id, actual_qty: 40.0, unit: 'KG' },
      { item_id: oilItem.id, actual_qty: 10.5, unit: 'LITRE' },
      { item_id: spiceItem.id, actual_qty: 1.2, unit: 'KG' },
    ],
    p_output_qty: 188.0,
    p_damaged_pouches: 6.0,
    p_cartons_used: 9.0,
    p_labour_cost_paisa: 120000,
    p_power_fuel_cost_paisa: 60000,
    p_idempotency_key: '550e8400-e29b-41d4-a716-446655440002',
  });
  if (prodDupErr) throw new Error(`Idempotent production retry failed: ${prodDupErr.message}`);
  if (!prodDupRes.is_duplicate) throw new Error(`Expected is_duplicate: true on repeat production run!`);
  console.log(`[PASS] Production Idempotency Verified: repeat call returned existing run without duplicating 188 packets.`);

  const { data: stockPostProd } = await supClient.from('view_stock_summary').select('*');
  const mapStock = Object.fromEntries(stockPostProd.map(s => [s.item_code, Number(s.on_hand_qty)]));

  console.log(`[PASS] Post-Production Stock Balances:`);
  console.log(`       Flour:   ${mapStock['RM-FLOUR']} kg (Expected: 120 kg)`);
  console.log(`       Oil:     ${mapStock['RM-OIL']} L (Expected: 19.5 L)`);
  console.log(`       Spice:   ${mapStock['RM-SPICE']} kg (Expected: 3.8 kg)`);
  console.log(`       Pouches: ${mapStock['PM-POUCH-200G']} pcs (Expected: 306 pcs)`);
  console.log(`       Cartons: ${mapStock['PM-CARTON']} pcs (Expected: 21 pcs)`);
  console.log(`       Murukku: ${mapStock['FG-MURUKKU-200G']} pkts (Expected: 238 pkts)`);

  if (mapStock['RM-FLOUR'] !== 120 || mapStock['RM-OIL'] !== 19.5 || mapStock['RM-SPICE'] !== 3.8 ||
      mapStock['PM-POUCH-200G'] !== 306 || mapStock['PM-CARTON'] !== 21 || mapStock['FG-MURUKKU-200G'] !== 238) {
    throw new Error('Post-production stock balances mismatch!');
  }

  // STEP 4: SALESMAN A ORDERS 150 PKTS FOR RETAILER A (TN) -> ADMIN APPROVES, INVOICES & DISPATCHES
  console.log('\n--- 4. RETAILER A: ORDER 150 PKTS -> APPROVE -> INVOICE -> DISPATCH ---');
  const salesAClient = makeClient();
  await salesAClient.auth.signInWithPassword({
    email: 'salesman_a@vibevault.local',
    password: 'Password123!',
  });
  const { data: retailerA } = await salesAClient.from('customers').select('id, name').eq('name', 'Retailer A').single();
  const { data: murukkuItem } = await salesAClient.from('items').select('id').eq('code', 'FG-MURUKKU-200G').single();

  const { data: retAOrder, error: retAOrderErr } = await salesAClient.rpc('rpc_submit_sales_order', {
    p_customer_id: retailerA.id,
    p_items: [{ item_id: murukkuItem.id, quantity: 150.0, unit: 'PACKET' }],
    p_idempotency_key: '660e8400-e29b-41d4-a716-446655440001',
    p_notes: 'Retailer A 150 pkts order',
  });
  if (retAOrderErr) throw new Error(`Retailer A order failed: ${retAOrderErr.message}`);

  const adminClient = makeClient();
  await adminClient.auth.signInWithPassword({
    email: 'admin@vibevault.local',
    password: 'Password123!',
  });

  const { data: retAAppRes, error: retAAppErr } = await adminClient.rpc('rpc_approve_and_invoice_sales_order', {
    p_order_id: retAOrder.order_id,
  });
  if (retAAppErr) throw new Error(`Retailer A approval failed: ${retAAppErr.message}`);

  console.log(`[PASS] Retailer A Invoice Generated: ${retAAppRes.invoice_no}`);
  console.log(`       Taxable: ${formatRupees(retAAppRes.taxable_amount_paisa)} (Expected: ₹7,500.00)`);
  console.log(`       CGST:    ${formatRupees(retAAppRes.cgst_amount_paisa)} (Expected: ₹187.50)`);
  console.log(`       SGST:    ${formatRupees(retAAppRes.sgst_amount_paisa)} (Expected: ₹187.50)`);
  console.log(`       Total:   ${formatRupees(retAAppRes.total_amount_paisa)} (Expected: ₹7,875.00)`);

  if (Number(retAAppRes.total_amount_paisa) !== 787500) {
    throw new Error(`Expected Retailer A total ₹7,875.00, got ${retAAppRes.total_amount_paisa}`);
  }

  // Dispatch Retailer A Invoice
  const { data: retADispRes, error: retADispErr } = await adminClient.rpc('rpc_dispatch_sales_invoice', {
    p_invoice_id: retAAppRes.invoice_id,
  });
  if (retADispErr) throw new Error(`Retailer A dispatch failed: ${retADispErr.message}`);

  const { data: stockAfterDisp } = await adminClient.from('view_stock_summary').select('*').eq('item_code', 'FG-MURUKKU-200G').single();
  console.log(`[PASS] Finished Murukku Stock after Dispatch: ${stockAfterDisp.on_hand_qty} pkts (Expected: 88 pkts)`);
  if (Number(stockAfterDisp.on_hand_qty) !== 88) {
    throw new Error(`Expected 88 pkts after dispatch, got ${stockAfterDisp.on_hand_qty}`);
  }

  // STEP 5: SALESMAN B ORDERS 120 PKTS FOR DISTRIBUTOR B (KA)
  console.log('\n--- 5. DISTRIBUTOR B: ORDER 120 PKTS WITH 88 PKTS ON HAND ---');
  const salesBClient = makeClient();
  await salesBClient.auth.signInWithPassword({
    email: 'salesman_b@vibevault.local',
    password: 'Password123!',
  });
  const { data: distB } = await salesBClient.from('customers').select('id, name').eq('name', 'Distributor B').single();

  const { data: distBOrder, error: distBOrderErr } = await salesBClient.rpc('rpc_submit_sales_order', {
    p_customer_id: distB.id,
    p_items: [{ item_id: murukkuItem.id, quantity: 120.0, unit: 'PACKET' }],
    p_idempotency_key: '660e8400-e29b-41d4-a716-446655440002',
    p_notes: 'Distributor B 120 pkts order',
  });
  if (distBOrderErr) throw new Error(`Distributor B order submission failed: ${distBOrderErr.message}`);

  console.log(`[PASS] Salesman B Order Created: ${distBOrder.order_no}`);
  console.log(`       Taxable:     ${formatRupees(distBOrder.taxable_amount_paisa)} (Expected: ₹6,000.00)`);
  console.log(`       IGST Preview:${formatRupees(distBOrder.igst_amount_paisa)} (Expected: ₹300.00)`);
  console.log(`       Grand Total: ${formatRupees(distBOrder.grand_total_paisa)} (Expected: ₹6,300.00)`);

  if (Number(distBOrder.igst_amount_paisa) !== 30000) {
    throw new Error(`Expected ₹300.00 IGST preview, got ${distBOrder.igst_amount_paisa}`);
  }

  // Admin evaluates Distributor B order -> Must set PENDING_STOCK with shortage 32 pkts
  console.log('\n--- 5b. Admin Evaluates Shortage on Distributor B ---');
  const { data: distBEvalRes, error: distBEvalErr } = await adminClient.rpc('rpc_approve_and_invoice_sales_order', {
    p_order_id: distBOrder.order_id,
  });
  if (distBEvalErr) throw new Error(`Distributor B evaluation failed: ${distBEvalErr.message}`);

  console.log(`[PASS] Shortage Evaluation Result:`);
  console.log(`       Success Flag: ${distBEvalRes.success} (Expected: false)`);
  console.log(`       Status:       ${distBEvalRes.status} (Expected: PENDING_STOCK)`);
  console.log(`       Shortage Qty: ${distBEvalRes.shortage_qty} pkts (Expected: 32 pkts)`);
  console.log(`       IGST Preview: ${formatRupees(distBEvalRes.tax_preview?.igst_amount_paisa)} (Expected: ₹300.00)`);

  if (distBEvalRes.success !== false || distBEvalRes.status !== 'PENDING_STOCK' || Number(distBEvalRes.shortage_qty) !== 32) {
    throw new Error('Distributor B shortage evaluation failed rules!');
  }

  // STEP 6: STRICT NEGATIVE REGRESSION CHECKS ON DISTRIBUTOR B
  console.log('\n--- 6. RIGOROUS DATABASE REGRESSION ENFORCEMENT CHECKS ---');

  // 6a. Check Sales Invoices for Distributor B: MUST BE 0
  const { data: distBInvs } = await adminClient.from('sales_invoices').select('id, invoice_no').eq('order_id', distBOrder.order_id);
  console.log(`[REGRESSION 1] Invoices count for Distributor B: ${distBInvs.length} (Expected: 0)`);
  if (distBInvs.length !== 0) {
    throw new Error(`CRITICAL FAILURE: ${distBInvs.length} invoice(s) created for PENDING_STOCK order!`);
  }

  // 6b. Check Available Stock: Zero stock should be reserved for Distributor B (Available must be 88 pkts)
  const { data: stockAfterDistB } = await adminClient.from('view_available_stock').select('*').eq('item_code', 'FG-MURUKKU-200G').single();
  console.log(`[REGRESSION 2] Stock after Distributor B shortage: On Hand: ${stockAfterDistB.on_hand_qty}, Available: ${stockAfterDistB.available_qty} (Expected: 88.00 / 88.00)`);
  if (Number(stockAfterDistB.available_qty) !== 88) {
    throw new Error(`CRITICAL FAILURE: Stock reserved despite shortage! Available: ${stockAfterDistB.available_qty}`);
  }

  // 6c. Negative Test: Direct INSERT into sales_invoices for PENDING_STOCK order MUST be blocked by DB Trigger
  console.log('[REGRESSION 3] Testing DB trigger blocks direct sales_invoices insert for PENDING_STOCK order...');
  const { error: trgInvErr } = await adminClient.from('sales_invoices').insert({
    order_id: distBOrder.order_id,
    customer_id: distB.id,
    invoice_no: 'INV-ILLEGAL-001',
    invoice_date: '2024-04-10',
    place_of_supply_state_code: '29',
    is_inter_state: true,
    taxable_amount_paisa: 600000,
    igst_rate_percent: 5.0,
    igst_amount_paisa: 30000,
    total_amount_paisa: 630000,
    status: 'POSTED',
  });
  if (!trgInvErr) {
    throw new Error('CRITICAL SECURITY/DATA INTEGRITY BREACH: Trigger allowed sales_invoice for PENDING_STOCK order!');
  }
  console.log(`[PASS] DB Trigger blocked illegal invoice creation: "${trgInvErr.message}"`);

  // 6d. Negative Test: Calling rpc_dispatch_sales_invoice with invalid ID or PENDING_STOCK MUST be blocked
  console.log('[REGRESSION 4] Testing rpc_dispatch_sales_invoice rejects non-existent or un-invoiced orders...');
  const { error: dispInvalidErr } = await adminClient.rpc('rpc_dispatch_sales_invoice', {
    p_invoice_id: '00000000-0000-0000-0000-000000000000',
  });
  if (!dispInvalidErr) {
    throw new Error('CRITICAL: rpc_dispatch_sales_invoice did not reject non-existent invoice!');
  }
  console.log(`[PASS] rpc_dispatch_sales_invoice correctly rejected: "${dispInvalidErr.message}"`);

  // 6e. Negative Test: Calling rpc_record_customer_payment with NULL p_invoice_id MUST be blocked
  console.log('[REGRESSION 5] Testing rpc_record_customer_payment rejects NULL p_invoice_id...');
  const { error: payNullErr } = await adminClient.rpc('rpc_record_customer_payment', {
    p_customer_id: distB.id,
    p_invoice_id: null,
    p_amount_paisa: 630000,
    p_reference_no: 'ILLEGAL-PAY-1',
  });
  if (!payNullErr) {
    throw new Error('CRITICAL: rpc_record_customer_payment accepted NULL invoice_id!');
  }
  console.log(`[PASS] rpc_record_customer_payment correctly rejected NULL invoice: "${payNullErr.message}"`);

  // 6f. Negative Test: Direct INSERT into sales_payments without invoice or against draft/pending invoice MUST be blocked
  console.log('[REGRESSION 6] Testing sales_payments trigger blocks un-invoiced payments...');
  const { error: trgPayErr } = await adminClient.from('sales_payments').insert({
    customer_id: distB.id,
    invoice_id: null,
    amount_paisa: 630000,
    payment_mode: 'NEFT',
    reference_no: 'ILLEGAL-PAY-2',
  });
  if (!trgPayErr) {
    throw new Error('CRITICAL: Trigger allowed sales_payments insert without invoice!');
  }
  console.log(`[PASS] DB Trigger blocked illegal payment: "${trgPayErr.message}"`);

  // 6g. Check view_customer_receivables_aging for Distributor B: MUST BE 0 ROWS (No receivable)
  const { data: distBAging } = await adminClient.from('view_customer_receivables_aging').select('*').eq('customer_id', distB.id);
  console.log(`[REGRESSION 7] Receivables aging records for Distributor B: ${distBAging.length} (Expected: 0)`);
  if (distBAging.length !== 0) {
    throw new Error(`CRITICAL FAILURE: Receivables record exists for pending customer Distributor B! Outstanding: ${distBAging[0].outstanding_balance_paisa}`);
  }
  console.log(`[PASS] Verified: Distributor B has zero receivables and zero invoices.`);

  // STEP 7: RECORD RETAILER A PAYMENT (₹4,000.00 via NEFT)
  console.log('\n--- 7. RECORD RETAILER A PAYMENT (₹4,000.00) ---');
  const { data: retAPayRes, error: retAPayErr } = await adminClient.rpc('rpc_record_customer_payment', {
    p_customer_id: retailerA.id,
    p_invoice_id: retAAppRes.invoice_id,
    p_payment_date: '2024-04-12',
    p_amount_paisa: 400000,
    p_payment_mode: 'NEFT',
    p_reference_no: 'UTR-REGRESSION-001',
  });
  if (retAPayErr) throw new Error(`Retailer A payment failed: ${retAPayErr.message}`);

  console.log(`[PASS] Payment Recorded:`);
  console.log(`       Invoice Total Amount: ${formatRupees(retAPayRes.total_invoiced_paisa)} (Expected: ₹7,875.00)`);
  console.log(`       Total Paid:           ${formatRupees(retAPayRes.total_paid_paisa)} (Expected: ₹4,000.00)`);
  console.log(`       Outstanding Balance:  ${formatRupees(retAPayRes.outstanding_balance_paisa)} (Expected: ₹3,875.00)`);

  if (Number(retAPayRes.total_invoiced_paisa) !== 787500 || Number(retAPayRes.outstanding_balance_paisa) !== 387500) {
    throw new Error('Retailer A payment balance verification failed!');
  }

  // STEP 8: FINAL SUMMARY CHECKS
  console.log('\n======================================================================');
  console.log('FINAL BENCHMARK STATE ASSERTIONS:');
  console.log('======================================================================');
  const { data: finalMurukku } = await adminClient.from('view_stock_summary').select('*').eq('item_code', 'FG-MURUKKU-200G').single();
  const { data: allAging } = await adminClient.from('view_customer_receivables_aging').select('*');

  console.log(`1. Finished Murukku Stock: On-Hand = ${finalMurukku.on_hand_qty} pkts, Available = ${finalMurukku.available_qty} pkts`);
  console.log(`2. Total Active Debtors:   ${allAging.length} customer(s)`);
  for (const row of allAging) {
    console.log(`   - ${row.customer_name}: Invoiced ${formatRupees(row.total_invoiced_paisa)} | Paid ${formatRupees(row.total_paid_paisa)} | Outstanding ${formatRupees(row.outstanding_balance_paisa)}`);
  }

  if (Number(finalMurukku.on_hand_qty) !== 88 || Number(finalMurukku.available_qty) !== 88) {
    throw new Error(`Final finished stock mismatch: ${finalMurukku.on_hand_qty}`);
  }
  if (allAging.length !== 1 || allAging[0].customer_name !== 'Retailer A' || Number(allAging[0].outstanding_balance_paisa) !== 387500) {
    throw new Error('Final receivables aging mismatch!');
  }

  console.log('\n>>> ALL BENCHMARK & REGRESSION ASSERTIONS COMPLETED SUCCESSFULLY! <<<\n');
}

runRegressionSuite().catch(err => {
  console.error('\n[FATAL ERROR IN REGRESSION SUITE]', err);
  process.exit(1);
});
