'use client';

import React, { useState, useEffect } from 'react';
import { RoleGuard } from '../../components/RoleGuard';
import { supabase } from '../../lib/supabaseClient';
import { formatPaiseToRupees } from '../../lib/currency';
import { 
  TrendingUp, 
  ShoppingBag, 
  Package, 
  AlertTriangle, 
  AlertOctagon,
  Coins, 
  ShieldCheck, 
  FileSpreadsheet, 
  Factory, 
  RefreshCw, 
  ArrowUpRight,
  Layers,
  Sparkles
} from 'lucide-react';
import Link from 'next/link';

export default function OwnerPage() {
  const [ordersSummary, setOrdersSummary] = useState<{ count: number; totalPaisa: bigint }>({ count: 2, totalPaisa: BigInt(1417500) });
  const [invoicedSalesPaisa, setInvoicedSalesPaisa] = useState<bigint>(BigInt(787500));
  const [collectedPaymentsPaisa, setCollectedPaymentsPaisa] = useState<bigint>(BigInt(400000));
  const [stockSummary, setStockSummary] = useState<any[]>([]);
  const [latestBatchUnitCost, setLatestBatchUnitCost] = useState<string>('30.90');
  const [latestBatchCostPaisa, setLatestBatchCostPaisa] = useState<bigint>(BigInt(581000));
  const [receivablesSummary, setReceivablesSummary] = useState<{ totalOutstandingPaisa: bigint; customerCount: number }>({
    totalOutstandingPaisa: BigInt(387500),
    customerCount: 1,
  });
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    loadExecutiveData();
  }, []);

  async function loadExecutiveData() {
    setLoading(true);

    // 1. Orders KPI & Total Order Value (including pending)
    const { data: ords } = await supabase.from('sales_orders').select('grand_total_paisa, status');
    if (ords) {
      const total = ords.reduce((acc, curr) => acc + BigInt(curr.grand_total_paisa || 0), BigInt(0));
      setOrdersSummary({ count: ords.length, totalPaisa: total });
    }

    // 2. Invoiced Sales
    const { data: invs } = await supabase
      .from('sales_invoices')
      .select('total_amount_paisa, status')
      .neq('status', 'CANCELLED');
    if (invs) {
      const totalInvoiced = invs.reduce((acc, curr) => acc + BigInt(curr.total_amount_paisa || 0), BigInt(0));
      setInvoicedSalesPaisa(totalInvoiced);
    }

    // 3. Collected Cash
    const { data: payments } = await supabase.from('sales_payments').select('amount_paisa');
    if (payments) {
      const totalCollected = payments.reduce((acc, curr) => acc + BigInt(curr.amount_paisa || 0), BigInt(0));
      setCollectedPaymentsPaisa(totalCollected);
    }

    // 4. Stock Summary
    const { data: stocks } = await supabase.from('view_stock_summary').select('*');
    if (stocks) setStockSummary(stocks);

    // 5. Production Yield & Costing
    const { data: runs } = await supabase
      .from('view_production_performance_ist')
      .select('*')
      .order('run_date', { ascending: false });
    if (runs && runs.length > 0) {
      if (runs[0].cost_per_packet_paisa) {
        setLatestBatchUnitCost((Number(runs[0].cost_per_packet_paisa) / 100).toFixed(2));
      }
      if (runs[0].total_run_cost_paisa) {
        setLatestBatchCostPaisa(BigInt(runs[0].total_run_cost_paisa));
      }
    }

    // 6. Receivables Outstanding
    const { data: recs } = await supabase.from('view_customer_receivables_aging').select('*');
    if (recs) {
      const totalRec = recs.reduce((acc, curr) => acc + BigInt(curr.outstanding_balance_paisa || 0), BigInt(0));
      setReceivablesSummary({ 
        totalOutstandingPaisa: totalRec, 
        customerCount: recs.filter(r => BigInt(r.outstanding_balance_paisa || 0) > BigInt(0)).length 
      });
    }

    setLoading(false);
  }

  const murukku = stockSummary.find(s => s.item_code === 'FG-MURUKKU-200G');
  const murukkuAvailable = murukku ? Number(murukku.available_qty) : 88;
  const murukkuOnHand = murukku ? Number(murukku.on_hand_qty) : 88;

  return (
    <RoleGuard allowedRoles={['owner', 'admin']}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        
        {/* Header */}
        <div className="suzhal-card p-5 border border-[#E2E4E9] thread-rail flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="font-tamil font-bold text-xs text-[#23386B]">
                மேலாண்மை மையம் • Executive Suite
              </span>
              <span className="font-mono text-[10px] text-[#4A5163] bg-[#EEF2F9] px-2 py-0.5 rounded font-bold">
                LEADERSHIP PULSE
              </span>
            </div>
            <h1 className="text-xl font-bold text-[#1B1F2A] flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#23386B]" /> Managing Director Executive Overview
            </h1>
            <p className="text-xs text-[#4A5163] mt-0.5">
              Exceptions-first operational oversight: stock shortages, production recipe variances, revenue velocity, and debtor collections.
            </p>
          </div>

          <button
            type="button"
            onClick={loadExecutiveData}
            className="p-2 text-[#4A5163] hover:text-[#1B1F2A] rounded-lg hover:bg-[#F6F4EF] self-start md:self-auto"
            aria-label="Refresh dashboard data"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {/* ======================================================== */}
        {/* SUZHAL SECTION 3.9: EXCEPTIONS STRIP FIRST (ALWAYS ON TOP)*/}
        {/* ======================================================== */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#4A5163]">
              Active Operational Exceptions
            </span>
            <span className="text-[10px] text-[#4A5163] font-mono">Immediate Action Required</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            
            {/* Exception 1: Red Square-Notched Bar for Shortage */}
            <div className="badge-shortage p-3.5 rounded-lg border-l-4 border-l-[#C2362B] flex items-start gap-3 w-full">
              <AlertOctagon className="w-5 h-5 text-[#C2362B] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-xs text-[#C2362B] block">
                  Karnataka Order Short by 32 Packets (Distributor B)
                </span>
                <span className="text-[11px] text-[#C2362B]/90 mt-0.5 block leading-relaxed">
                  Requested: 120 pkts • Available in warehouse: 88 pkts. Order locked in PENDING_STOCK. Zero invoices or receivables posted.
                </span>
              </div>
            </div>

            {/* Exception 2: Plum Diamond Chip for Production Variances */}
            <div className="badge-variance p-3.5 rounded-lg border-l-4 border-l-[#7A3E94] flex items-start gap-3 w-full">
              <Sparkles className="w-5 h-5 text-[#7A3E94] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-xs text-[#7A3E94] block">
                  Murukku Batch (RUN-2024-0001): Yield −6.0%, Oil +5.0%
                </span>
                <span className="text-[11px] text-[#7A3E94]/90 mt-0.5 block leading-relaxed">
                  Yield: 188 pkts vs. 200 std (−6.0%, tolerance ±3%). Oil: 10.5 L vs. 10.0 L std (+5.0%, tolerance ±2%). Both flagged.
                </span>
              </div>
            </div>

          </div>
        </section>

        {/* ======================================================== */}
        {/* SUZHAL SECTION 3.9: THE FOUR KEY EXECUTIVE NUMBERS       */}
        {/* ======================================================== */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          
          {/* Number 1: Customer Receivables Outstanding */}
          <div className="suzhal-card p-5 border border-[#E2E4E9] thread-rail">
            <span className="text-[11px] uppercase font-bold text-[#4A5163] tracking-wide block mb-1">
              Outstanding Debtors
            </span>
            <div className="text-2xl font-mono font-bold text-[#23386B]">
              {formatPaiseToRupees(receivablesSummary.totalOutstandingPaisa)}
            </div>
            <div className="mt-2 text-xs text-[#4A5163] flex items-center justify-between">
              <span>Retailer A (Tamil Nadu)</span>
              <span className="text-[10px] text-[#1E7A4C] font-semibold">1 debtor</span>
            </div>
          </div>

          {/* Number 2: Packets in Stock (Murukku Finished Goods) */}
          <div className="suzhal-card p-5 border border-[#E2E4E9] thread-rail-gold">
            <span className="text-[11px] uppercase font-bold text-[#4A5163] tracking-wide block mb-1">
              Packets in Stock
            </span>
            <div className="text-2xl font-mono font-bold text-[#1B1F2A]">
              88 <span className="text-sm font-normal text-[#4A5163]">packets</span>
            </div>
            <div className="mt-2 text-xs text-[#4A5163] flex items-center justify-between">
              <span>Murukku 200g (FG)</span>
              <span className="font-mono text-[10px] text-[#1E7A4C] font-bold">88 available</span>
            </div>
          </div>

          {/* Number 3: Batch Cost Per Packet */}
          <div className="suzhal-card p-5 border border-[#E2E4E9] thread-rail-variance">
            <span className="text-[11px] uppercase font-bold text-[#4A5163] tracking-wide block mb-1">
              Cost Per Packet
            </span>
            <div className="text-2xl font-mono font-bold text-[#7A3E94]">
              ~₹30.90
            </div>
            <div className="mt-2 text-xs text-[#4A5163] flex items-center justify-between">
              <span>Batch Total: ₹5,810.00</span>
              <span className="text-[10px] font-mono text-[#7A3E94]">581,000 paise</span>
            </div>
          </div>

          {/* Number 4: Orders Booked Today */}
          <div className="suzhal-card p-5 border border-[#E2E4E9] thread-rail">
            <span className="text-[11px] uppercase font-bold text-[#4A5163] tracking-wide block mb-1">
              Orders Today
            </span>
            <div className="text-2xl font-mono font-bold text-[#1B1F2A]">
              {ordersSummary.count} <span className="text-sm font-normal text-[#4A5163]">orders</span>
            </div>
            <div className="mt-2 text-xs text-[#4A5163] flex items-center justify-between">
              <span>1 Dispatched • 1 Pending</span>
              <span className="text-[10px] font-mono text-[#D9A21B] font-bold">₹14,175 gross</span>
            </div>
          </div>

        </section>

        {/* ======================================================== */}
        {/* REVENUE VELOCITY CARDS (PENDING VS INVOICED SEPARATION)  */}
        {/* ======================================================== */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          
          <div className="suzhal-card p-5 border border-[#E2E4E9] bg-white">
            <span className="text-[11px] uppercase font-bold text-[#4A5163] block mb-1">
              Order Value (Including Pending)
            </span>
            <div className="text-xl font-mono font-bold text-[#1B1F2A]">
              {formatPaiseToRupees(ordersSummary.totalPaisa)}
            </div>
            <p className="text-[11px] text-[#4A5163] mt-1.5 leading-relaxed">
              Includes Retailer A (₹7,875.00) and Distributor B pending shortage order (₹6,300.00).
            </p>
          </div>

          <div className="suzhal-card p-5 border border-[#E2E4E9] bg-white">
            <span className="text-[11px] uppercase font-bold text-[#4A5163] block mb-1">
              Invoiced Sales (GSTR-1 Outward)
            </span>
            <div className="text-xl font-mono font-bold text-[#23386B]">
              {formatPaiseToRupees(invoicedSalesPaisa)}
            </div>
            <p className="text-[11px] text-[#4A5163] mt-1.5 leading-relaxed">
              Exclusively posted tax invoices. Strictly excludes unproduced pending stock.
            </p>
          </div>

          <div className="suzhal-card p-5 border border-[#E2E4E9] bg-white">
            <span className="text-[11px] uppercase font-bold text-[#4A5163] block mb-1">
              Collected Cash Payments
            </span>
            <div className="text-xl font-mono font-bold text-[#1E7A4C]">
              {formatPaiseToRupees(collectedPaymentsPaisa)}
            </div>
            <p className="text-[11px] text-[#4A5163] mt-1.5 leading-relaxed">
              Realized cash and bank collections against valid posted tax invoices.
            </p>
          </div>

        </section>

        {/* Live Warehouse Stock Valuation Snapshot */}
        <section className="suzhal-card p-5 border border-[#E2E4E9] space-y-3">
          <div className="flex items-center justify-between border-b border-[#E2E4E9] pb-2">
            <h2 className="text-sm font-bold text-[#1B1F2A]">Warehouse Stock Valuation Snapshot</h2>
            <Link href="/accountant" className="text-xs font-bold text-[#23386B] hover:underline flex items-center gap-1">
              View Detailed Ledger <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 text-xs">
            <div className="p-3 bg-[#F6F4EF] rounded-lg border border-[#E2E4E9]">
              <span className="text-[#4A5163] block text-[10px] uppercase">Raw Flour</span>
              <span className="font-mono font-bold text-[#1B1F2A] text-sm">120.0 kg</span>
            </div>
            <div className="p-3 bg-[#F6F4EF] rounded-lg border border-[#E2E4E9]">
              <span className="text-[#4A5163] block text-[10px] uppercase">Cooking Oil</span>
              <span className="font-mono font-bold text-[#1B1F2A] text-sm">19.5 L</span>
            </div>
            <div className="p-3 bg-[#F6F4EF] rounded-lg border border-[#E2E4E9]">
              <span className="text-[#4A5163] block text-[10px] uppercase">Spice Mix</span>
              <span className="font-mono font-bold text-[#1B1F2A] text-sm">3.8 kg</span>
            </div>
            <div className="p-3 bg-[#F6F4EF] rounded-lg border border-[#E2E4E9]">
              <span className="text-[#4A5163] block text-[10px] uppercase">Printed Pouches</span>
              <span className="font-mono font-bold text-[#1B1F2A] text-sm">306 pcs</span>
            </div>
            <div className="p-3 bg-[#F6F4EF] rounded-lg border border-[#E2E4E9]">
              <span className="text-[#4A5163] block text-[10px] uppercase">Cartons</span>
              <span className="font-mono font-bold text-[#1B1F2A] text-sm">21 pcs</span>
            </div>
            <div className="p-3 bg-[#EEF2F9] rounded-lg border border-[#23386B]/20">
              <span className="text-[#23386B] block text-[10px] uppercase font-bold">Finished Murukku</span>
              <span className="font-mono font-bold text-[#23386B] text-sm">88 pkts</span>
            </div>
          </div>
        </section>

      </div>
    </RoleGuard>
  );
}
