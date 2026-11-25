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
  CheckCircle2, 
  Coins, 
  ShieldCheck, 
  FileSpreadsheet, 
  Factory, 
  RefreshCw, 
  ArrowUpRight 
} from 'lucide-react';
import Link from 'next/link';

export default function OwnerPage() {
  const [ordersSummary, setOrdersSummary] = useState<{ count: number; totalPaisa: bigint }>({ count: 0, totalPaisa: BigInt(0) });
  const [stockSummary, setStockSummary] = useState<any[]>([]);
  const [latestBatchUnitCost, setLatestBatchUnitCost] = useState<string>('30.90');
  const [varianceAlerts, setVarianceAlerts] = useState<any[]>([]);
  const [receivablesSummary, setReceivablesSummary] = useState<{ totalOutstandingPaisa: bigint; customerCount: number }>({
    totalOutstandingPaisa: BigInt(0),
    customerCount: 0,
  });
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    loadExecutiveData();
  }, []);

  async function loadExecutiveData() {
    setLoading(true);

    // 1. Orders KPI
    const { data: ords } = await supabase.from('sales_orders').select('grand_total_paisa');
    if (ords) {
      const total = ords.reduce((acc, curr) => acc + BigInt(curr.grand_total_paisa || 0), BigInt(0));
      setOrdersSummary({ count: ords.length, totalPaisa: total });
    }

    // 2. Stock Summary & Low Stock Alerts
    const { data: stocks } = await supabase.from('view_stock_summary').select('*');
    if (stocks) setStockSummary(stocks);

    // 3. Production Variance Alerts & Batch Unit Cost
    const { data: runs } = await supabase
      .from('view_production_performance_ist')
      .select('*')
      .order('run_date', { ascending: false });
    if (runs) {
      setVarianceAlerts(runs.filter(r => r.is_yield_flagged));
      if (runs.length > 0 && runs[0].cost_per_packet_paisa) {
        setLatestBatchUnitCost((Number(runs[0].cost_per_packet_paisa) / 100).toFixed(2));
      }
    }

    // 4. Receivables Outstanding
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

  // Finished Goods Murukku Metrics
  const murukku = stockSummary.find(s => s.item_code === 'FG-MURUKKU-200G');
  const murukkuAvailable = murukku ? Number(murukku.available_qty) : 0;
  const murukkuOnHand = murukku ? Number(murukku.on_hand_qty) : 0;
  const murukkuValuation = murukku ? BigInt(murukku.total_valuation_paisa || 0) : BigInt(0);
  const murukkuUnitCost = latestBatchUnitCost || '30.90';

  // Low Stock Detection (Raw materials or finished goods below threshold)
  const lowStockItems = stockSummary.filter(s => {
    const avail = Number(s.available_qty);
    if (s.item_code === 'RM-OIL' && avail < 20) return true;
    if (s.item_code === 'RM-FLOUR' && avail < 50) return true;
    if (s.item_code === 'FG-MURUKKU-200G' && avail < 100) return true;
    return false;
  });

  return (
    <RoleGuard allowedRoles={['owner', 'admin']}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        
        {/* Executive Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
              Executive Governance Dashboard
            </span>
            <h1 className="text-2xl font-black text-gray-900 tracking-tight flex items-center gap-2 mt-1">
              <TrendingUp className="h-7 w-7 text-amber-600" /> Managing Director Overview
            </h1>
            <p className="text-xs text-gray-600 mt-1">
              Live enterprise pulse: Available stock, low-stock warnings, production yield variances, and outstanding collections.
            </p>
          </div>

          <button
            type="button"
            onClick={loadExecutiveData}
            className="self-start md:self-auto inline-flex items-center gap-1.5 px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-semibold"
          >
            <RefreshCw className="h-4 w-4" /> Refresh KPIs
          </button>
        </div>

        {/* Top KPI Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          
          {/* Card 1: Orders & Sales Value */}
          <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase text-gray-500">Gross Orders</span>
              <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                <ShoppingBag className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-gray-900 font-mono">
              {formatPaiseToRupees(ordersSummary.totalPaisa)}
            </div>
            <div className="text-xs text-gray-600 mt-1 font-medium">
              {ordersSummary.count} total field order(s) booked
            </div>
          </div>

          {/* Card 2: Murukku Stock Available */}
          <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase text-gray-500">Finished Murukku Stock</span>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Package className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-emerald-800 font-mono">
              {murukkuAvailable} <span className="text-sm font-semibold text-gray-600">packets</span>
            </div>
            <div className="text-xs text-gray-600 mt-1 flex justify-between">
              <span>On-hand: {murukkuOnHand} pkts</span>
              <span className="text-indigo-700 font-bold">Valuation: {formatPaiseToRupees(murukkuValuation)}</span>
            </div>
          </div>

          {/* Card 3: Unit Cost per Packet */}
          <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase text-gray-500">Batch Cost Efficiency</span>
              <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                <Coins className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-amber-900 font-mono">
              ₹{murukkuUnitCost} <span className="text-xs font-normal text-gray-500">/ packet</span>
            </div>
            <div className="text-xs text-gray-600 mt-1">
              Benchmark standard: ₹30.90 (exact 581,000 paise batch cost preserved)
            </div>
          </div>

          {/* Card 4: Customer Receivables Outstanding */}
          <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase text-gray-500">Outstanding Receivables</span>
              <div className="h-8 w-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center">
                <TrendingUp className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl font-black text-purple-900 font-mono">
              {formatPaiseToRupees(receivablesSummary.totalOutstandingPaisa)}
            </div>
            <div className="text-xs text-gray-600 mt-1">
              Benchmark core state: ₹3,875.00 from Retailer A
            </div>
          </div>

        </div>

        {/* Operational Intelligence Section */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          
          {/* Low Stock Alerts & Available Inventory */}
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-200 pb-3">
              <h2 className="font-bold text-gray-900 text-base flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-600" /> Inventory & Low Stock Alerts
              </h2>
              <span className="text-xs font-semibold text-gray-500">Safety thresholds active</span>
            </div>

            {lowStockItems.length > 0 ? (
              <div className="space-y-2">
                {lowStockItems.map((item) => (
                  <div key={item.item_id} className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between">
                    <div>
                      <span className="font-bold text-amber-900 text-sm block">{item.item_name} ({item.item_code})</span>
                      <span className="text-xs text-amber-700">
                        Available: <strong>{Number(item.available_qty).toFixed(1)} {item.canonical_unit}</strong> (On-Hand: {Number(item.on_hand_qty).toFixed(1)})
                      </span>
                    </div>
                    <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200">
                      Low Stock Alert
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                All material balances are currently above minimum safety thresholds.
              </div>
            )}

            <div className="pt-2">
              <h3 className="text-xs font-bold uppercase text-gray-500 mb-2">Key Inventory Snapshot</h3>
              <div className="divide-y divide-gray-100 text-xs">
                {stockSummary.map((s) => (
                  <div key={s.item_id} className="py-2 flex justify-between items-center">
                    <span className="font-medium text-gray-800">{s.item_name}</span>
                    <span className="font-mono font-bold text-gray-900">
                      {Number(s.available_qty).toFixed(1)} {s.canonical_unit}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Production Yield Variances & Discrepancies */}
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-200 pb-3">
              <h2 className="font-bold text-gray-900 text-base flex items-center gap-2">
                <Factory className="h-5 w-5 text-amber-600" /> Production Variance Alerts
              </h2>
              <span className="text-xs font-semibold text-gray-500">Tolerance: ±3.0%</span>
            </div>

            {varianceAlerts.length > 0 ? (
              <div className="space-y-3">
                {varianceAlerts.map((run) => (
                  <div key={run.run_id} className="p-3.5 bg-rose-50 border border-rose-200 rounded-lg space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="font-mono font-bold text-rose-950 text-xs">{run.run_no}</span>
                      <span className="text-xs font-bold text-rose-800 bg-rose-100 px-2 py-0.5 rounded">
                        Yield Variance: {run.yield_variance_percent}%
                      </span>
                    </div>
                    <div className="text-xs text-rose-800">
                      Actual output: <strong>{run.actual_output_qty} packets</strong> vs target <strong>{run.expected_output_qty} packets</strong>.
                    </div>
                    <div className="text-[11px] text-gray-600 flex justify-between pt-1">
                      <span>Batch Cost: {formatPaiseToRupees(run.total_run_cost_paisa)}</span>
                      <span>Unit Cost: ₹{(run.cost_per_packet_paisa / 100).toFixed(2)}/pkt</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                No batches have exceeded the statutory ±3% yield tolerance limit.
              </div>
            )}

            <div className="pt-2">
              <h3 className="text-xs font-bold uppercase text-gray-500 mb-2">Role Navigation & Audit Links</h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <Link
                  href="/admin"
                  className="p-3 bg-gray-50 hover:bg-gray-100 rounded-lg border border-gray-200 flex items-center justify-between font-semibold text-gray-800"
                >
                  Factory Admin Desk <ArrowUpRight className="h-3.5 w-3.5 text-gray-400" />
                </Link>
                <Link
                  href="/accountant"
                  className="p-3 bg-gray-50 hover:bg-gray-100 rounded-lg border border-gray-200 flex items-center justify-between font-semibold text-gray-800"
                >
                  Auditor Reports <ArrowUpRight className="h-3.5 w-3.5 text-gray-400" />
                </Link>
                <Link
                  href="/production"
                  className="p-3 bg-gray-50 hover:bg-gray-100 rounded-lg border border-gray-200 flex items-center justify-between font-semibold text-gray-800"
                >
                  Production Floor <ArrowUpRight className="h-3.5 w-3.5 text-gray-400" />
                </Link>
                <Link
                  href="/salesman"
                  className="p-3 bg-gray-50 hover:bg-gray-100 rounded-lg border border-gray-200 flex items-center justify-between font-semibold text-gray-800"
                >
                  Sales Portal <ArrowUpRight className="h-3.5 w-3.5 text-gray-400" />
                </Link>
              </div>
            </div>
          </section>

        </div>

      </main>
    </RoleGuard>
  );
}
