// Script: scripts/verify_credit_and_return_demo.mjs
// Description: Independent verification suite for Credit Notes and Physical Returns.
//              Tests that:
//              1. Credit Note reverses tax and receivables without altering physical stock.
//              2. Damaged/Scrap physical return records return voucher without adding to sellable inventory.
//              3. Resalable physical return records return voucher, restores sellable stock, and creates FIFO cost layer.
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

async function runCreditAndReturnVerification() {
  console.log('======================================================================');
  console.log('VERIFYING CREDIT NOTES & PHYSICAL RETURN RECEIPTS (ISOLATED TEST)');
  console.log('======================================================================\n');

  // Authenticate Admin and Salesman
  const adminClient = makeClient();
  await adminClient.auth.signInWithPassword({
    email: 'admin@vibevault.local',
    password: 'Password123!',
  });

  const salesClient = makeClient();
  await salesClient.auth.signInWithPassword({
    email: 'salesman.a@vibevault.local',
    password: 'Password123!',
  });

  // 1. Fetch current murukku stock
  const { data: stockBefore } = await adminClient
    .from('view_stock_summary')
    .select('*')
    .eq('item_code', 'FG-MURUKKU-200G')
    .single();

  const initialOnHand = Number(stockBefore.on_hand_qty);
  const initialAvailable = Number(stockBefore.available_qty);
  console.log(`[STATE] Initial Finished Murukku: on_hand = ${initialOnHand}, available = ${initialAvailable}`);

  // Fetch Retailer A and Item
  const { data: retailer } = await adminClient
    .from('customers')
    .select('id, name, state_code')
    .eq('name', 'Retailer A')
    .single();

  const { data: murukkuItem } = await adminClient
    .from('items')
    .select('id, code, name')
    .eq('code', 'FG-MURUKKU-200G')
    .single();

  // 2. Find an existing posted & dispatched invoice for Retailer A
  const { data: existingInvoices } = await adminClient
    .from('sales_invoices')
    .select('*, items:sales_invoice_items(*)')
    .eq('customer_id', retailer.id)
    .eq('status', 'POSTED')
    .order('created_at', { ascending: false });

  if (!existingInvoices || existingInvoices.length === 0) {
    throw new Error('No posted sales invoice found for Retailer A to test credit note & returns against!');
  }

  const invoice = existingInvoices[0];
  console.log(`\n[STEP 1] Testing Credit Note against Invoice ${invoice.invoice_no} (${formatRupees(invoice.total_amount_paisa)})`);

  // Record receivables before credit note
  const { data: recBefore } = await adminClient
    .from('view_customer_receivables_aging')
    .select('*')
    .eq('customer_id', retailer.id)
    .single();
  const balanceBeforeCN = Number(recBefore.outstanding_balance_paisa);
  console.log(`[STATE] Retailer A Outstanding Balance before CN: ${formatRupees(balanceBeforeCN)}`);

  // Issue Credit Note reversing the invoice
  const { data: cnResult, error: cnErr } = await adminClient.rpc('rpc_issue_credit_note', {
    p_invoice_id: invoice.id,
    p_reason: 'Audit Verification: Transit damage credit',
    p_credit_items: null,
  });

  if (cnErr) throw new Error(`rpc_issue_credit_note failed: ${cnErr.message}`);
  console.log(`[PASS] Credit Note ${cnResult.credit_note_no} created successfully. Total credited: ${formatRupees(cnResult.total_reversal_paisa)}`);

  // Verify Receivables: Net billed becomes 0, outstanding balance becomes 0, customer credit due becomes ₹4,000
  const { data: recAfterCN } = await adminClient
    .from('view_customer_receivables_aging')
    .select('*')
    .eq('customer_id', retailer.id)
    .single();
  
  console.log(`[PASS] Retailer A Receivables after Credit Note:`);
  console.log(`       Total Invoiced:      ${formatRupees(recAfterCN.total_invoiced_paisa)}`);
  console.log(`       Total Credited:      ${formatRupees(recAfterCN.total_credited_paisa)}`);
  console.log(`       Net Billed:          ${formatRupees(recAfterCN.net_billed_paisa)} (Expected: ₹0.00)`);
  console.log(`       Total Paid:          ${formatRupees(recAfterCN.total_paid_paisa)} (Expected: ₹4,000.00)`);
  console.log(`       Outstanding Balance: ${formatRupees(recAfterCN.outstanding_balance_paisa)} (Expected: ₹0.00)`);
  console.log(`       Customer Credit Due: ${formatRupees(recAfterCN.customer_credit_due_paisa)} (Expected: ₹4,000.00)`);

  if (Number(recAfterCN.outstanding_balance_paisa) !== 0 || Number(recAfterCN.customer_credit_due_paisa) !== 400000) {
    throw new Error(`Receivables reconciliation mismatch after Credit Note! Outstanding: ${recAfterCN.outstanding_balance_paisa}, Credit Due: ${recAfterCN.customer_credit_due_paisa}`);
  }

  // CRITICAL CHECK: Verify physical stock DID NOT CHANGE after Credit Note
  const { data: stockAfterCN } = await adminClient
    .from('view_stock_summary')
    .select('*')
    .eq('item_code', 'FG-MURUKKU-200G')
    .single();
  console.log(`[PASS] Murukku Stock after Credit Note: on_hand = ${stockAfterCN.on_hand_qty} (Unchanged: ${initialOnHand})`);
  if (Number(stockAfterCN.on_hand_qty) !== initialOnHand) {
    throw new Error(`Stock changed after Credit Note! Expected ${initialOnHand}, got ${stockAfterCN.on_hand_qty}`);
  }

  // 3. Physical Return: DAMAGED Condition (Quarantined / Scrapped)
  console.log('\n[STEP 2] Physical Return Receipt with DAMAGED condition (5 packets)');
  const returnDamagedPayload = [
    {
      item_id: murukkuItem.id,
      quantity: 5,
      unit: 'PACKET'
    }
  ];

  const { data: retDamagedRes, error: retDamagedErr } = await adminClient.rpc('rpc_receive_sales_return', {
    p_invoice_id: invoice.id,
    p_items: returnDamagedPayload,
    p_remarks: 'Audit Verification: 5 pkts crushed in transit, rejected on intake inspection',
    p_condition: 'DAMAGED'
  });

  if (retDamagedErr) throw new Error(`Damaged return failed: ${retDamagedErr.message}`);
  console.log(`[PASS] Damaged return receipt ${retDamagedRes.receipt_no} created.`);

  // CRITICAL CHECK: Verify sellable finished goods stock did NOT increase for DAMAGED goods
  const { data: stockAfterDamaged } = await adminClient
    .from('view_stock_summary')
    .select('*')
    .eq('item_code', 'FG-MURUKKU-200G')
    .single();
  console.log(`[PASS] Murukku Stock after DAMAGED return: on_hand = ${stockAfterDamaged.on_hand_qty} (Unchanged: ${initialOnHand})`);
  if (Number(stockAfterDamaged.on_hand_qty) !== initialOnHand) {
    throw new Error(`Stock should not increase for DAMAGED return! Expected ${initialOnHand}, got ${stockAfterDamaged.on_hand_qty}`);
  }

  // 4. Physical Return: RESALABLE Condition (Prime Quality Restock)
  console.log('\n[STEP 3] Physical Return Receipt with RESALABLE condition (5 packets)');
  const returnResalablePayload = [
    {
      item_id: murukkuItem.id,
      quantity: 5,
      unit: 'PACKET'
    }
  ];

  const { data: retResalableRes, error: retResalableErr } = await adminClient.rpc('rpc_receive_sales_return', {
    p_invoice_id: invoice.id,
    p_items: returnResalablePayload,
    p_remarks: 'Audit Verification: 5 pkts in original sealed carton, verified pristine quality',
    p_condition: 'RESALABLE'
  });

  if (retResalableErr) throw new Error(`Resalable return failed: ${retResalableErr.message}`);
  console.log(`[PASS] Resalable return receipt ${retResalableRes.receipt_no} created.`);

  // CRITICAL CHECK: Verify sellable finished goods stock INCREASED by 5 packets
  const { data: stockAfterResalable } = await adminClient
    .from('view_stock_summary')
    .select('*')
    .eq('item_code', 'FG-MURUKKU-200G')
    .single();
  const expectedRestockedOnHand = initialOnHand + 5;
  console.log(`[PASS] Murukku Stock after RESALABLE return: on_hand = ${stockAfterResalable.on_hand_qty} (Expected: ${expectedRestockedOnHand})`);
  if (Number(stockAfterResalable.on_hand_qty) !== expectedRestockedOnHand) {
    throw new Error(`Stock mismatch! Expected ${expectedRestockedOnHand}, got ${stockAfterResalable.on_hand_qty}`);
  }

  // Verify FIFO cost layer was provisioned for the returned resalable 5 packets
  const { data: layers } = await adminClient
    .from('inventory_cost_layers')
    .select('*')
    .eq('item_id', murukkuItem.id)
    .gt('remaining_qty', 0)
    .order('created_at', { ascending: false });

  console.log(`[PASS] Active FIFO Cost Layers count for Murukku: ${layers.length}`);
  const newestLayer = layers[0];
  console.log(`[PASS] Newest FIFO layer remaining_qty = ${newestLayer.remaining_qty}, total_cost = ${formatRupees(newestLayer.total_cost_paisa)}`);
  if (Number(newestLayer.remaining_qty) !== 5) {
    throw new Error(`Expected newest FIFO layer to have remaining_qty = 5, got ${newestLayer.remaining_qty}`);
  }

  console.log('\n======================================================================');
  console.log('ALL CREDIT NOTE & PHYSICAL RETURN AUDIT INVARIANTS VERIFIED SUCCESSFULLY');
  console.log('======================================================================\n');
}

runCreditAndReturnVerification().catch((err) => {
  console.error('\nFAILED VERIFICATION:');
  console.error(err);
  process.exit(1);
});
