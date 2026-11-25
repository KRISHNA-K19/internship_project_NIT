'use client';

import React, { useState, useEffect } from 'react';
import { RoleGuard } from '../../components/RoleGuard';
import { StatusBadge } from '../../components/StatusBadge';
import { supabase } from '../../lib/supabaseClient';
import { formatPaiseToRupees } from '../../lib/currency';
import { 
  FileSpreadsheet, 
  Download, 
  Calendar, 
  RefreshCw, 
  Search, 
  Receipt, 
  Truck, 
  Layers, 
  Factory, 
  Clock, 
  CreditCard 
} from 'lucide-react';

type ReportTab = 'SALES' | 'PURCHASES' | 'STOCK' | 'PRODUCTION' | 'RECEIVABLES' | 'COLLECTIONS';

export default function AccountantPage() {
  const [activeTab, setActiveTab] = useState<ReportTab>('SALES');
  const [loading, setLoading] = useState<boolean>(true);
  
  // Date filters (covers historical benchmark 2024 through current year)
  const [startDate, setStartDate] = useState<string>('2024-01-01');
  const [endDate, setEndDate] = useState<string>('2026-12-31');

  // Report datasets
  const [salesRegister, setSalesRegister] = useState<any[]>([]);
  const [purchaseRegister, setPurchaseRegister] = useState<any[]>([]);
  const [stockSummary, setStockSummary] = useState<any[]>([]);
  const [stockLedger, setStockLedger] = useState<any[]>([]);
  const [prodPerf, setProdPerf] = useState<any[]>([]);
  const [receivables, setReceivables] = useState<any[]>([]);
  const [collections, setCollections] = useState<any[]>([]);

  useEffect(() => {
    loadReports();
  }, [startDate, endDate]);

  async function loadReports() {
    setLoading(true);

    // 1. Sales Register
    let sQuery = supabase.from('view_sales_register_ist').select('*');
    if (startDate) sQuery = sQuery.gte('invoice_date', startDate);
    if (endDate) sQuery = sQuery.lte('invoice_date', endDate);
    const { data: sData } = await sQuery.order('invoice_date', { ascending: false });
    if (sData) setSalesRegister(sData);

    // 2. Purchase Register
    let pQuery = supabase.from('view_purchase_register_ist').select('*');
    if (startDate) pQuery = pQuery.gte('invoice_date', startDate);
    if (endDate) pQuery = pQuery.lte('invoice_date', endDate);
    const { data: pData } = await pQuery.order('invoice_date', { ascending: false });
    if (pData) setPurchaseRegister(pData);

    // 3. Stock Summary & Ledger
    const { data: sumData } = await supabase.from('view_stock_summary').select('*').order('item_code');
    if (sumData) setStockSummary(sumData);

    const { data: ledData } = await supabase.from('view_stock_ledger_ist').select('*').order('movement_timestamp_ist', { ascending: false });
    if (ledData) setStockLedger(ledData);

    // 4. Production Performance
    let prQuery = supabase.from('view_production_performance_ist').select('*');
    if (startDate) prQuery = prQuery.gte('run_date', startDate);
    if (endDate) prQuery = prQuery.lte('run_date', endDate);
    const { data: prData } = await prQuery.order('run_date', { ascending: false });
    if (prData) setProdPerf(prData);

    // 5. Receivables Ageing
    const { data: recData } = await supabase.from('view_customer_receivables_aging').select('*').order('customer_name');
    if (recData) setReceivables(recData);

    // 6. Payment Collections
    let colQuery = supabase.from('view_payment_collections_ist').select('*');
    if (startDate) colQuery = colQuery.gte('payment_date', startDate);
    if (endDate) colQuery = colQuery.lte('payment_date', endDate);
    const { data: colData } = await colQuery.order('payment_date', { ascending: false });
    if (colData) setCollections(colData);

    setLoading(false);
  }

  // Generic CSV Export Handler
  function exportToCSV(data: any[], filename: string) {
    if (!data || data.length === 0) {
      alert('No data available to export.');
      return;
    }

    const headers = Object.keys(data[0]);
    const csvRows = [
      headers.join(','),
      ...data.map(row => 
        headers.map(field => {
          let val = row[field];
          if (val === null || val === undefined) val = '';
          else if (typeof val === 'string') val = `"${val.replace(/"/g, '""')}"`;
          return val;
        }).join(',')
      )
    ];

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${filename}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  return (
    <RoleGuard allowedRoles={['accountant', 'admin', 'owner']}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        
        {/* Accountant Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                Auditor & Compliance Suite
              </span>
              <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded">
                Read-Only Inspection
              </span>
            </div>
            <h1 className="text-2xl font-black text-gray-900 tracking-tight flex items-center gap-2 mt-1">
              <FileSpreadsheet className="h-7 w-7 text-blue-600" /> Statutory & Financial Audit Reports
            </h1>
            <p className="text-xs text-gray-600 mt-1">
              Read-only views for GST outward sales, inward purchases, FIFO stock valuation, production variances, and receivables ageing.
            </p>
          </div>

          {/* Date Range Filters & Refresh */}
          <div className="flex items-center gap-3 bg-gray-50 p-2.5 rounded-lg border border-gray-200 text-xs">
            <div className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-gray-500" />
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="border border-gray-300 rounded px-2 py-1 text-xs bg-white"
                aria-label="Start date filter"
              />
              <span className="text-gray-400">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="border border-gray-300 rounded px-2 py-1 text-xs bg-white"
                aria-label="End date filter"
              />
            </div>

            <button
              type="button"
              onClick={loadReports}
              className="p-1.5 text-gray-600 hover:text-gray-900 rounded hover:bg-gray-200"
              title="Refresh reports"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-gray-200 pb-px">
          {[
            { id: 'SALES', label: 'Sales & Outward GST', icon: Receipt },
            { id: 'PURCHASES', label: 'Purchase Register', icon: Truck },
            { id: 'STOCK', label: 'Stock Summary & Valuation', icon: Layers },
            { id: 'PRODUCTION', label: 'Production Yield & Costing', icon: Factory },
            { id: 'RECEIVABLES', label: 'Customer Receivables & Ageing', icon: Clock },
            { id: 'COLLECTIONS', label: 'Payment Collections', icon: CreditCard },
          ].map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as ReportTab)}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-bold whitespace-nowrap border-b-2 transition-all min-h-[44px] ${
                  isActive
                    ? 'border-blue-600 text-blue-700 bg-blue-50/50'
                    : 'border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* 1. SALES REGISTER TAB */}
        {activeTab === 'SALES' && (
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-gray-900 text-base">GST Outward Sales Register (view_sales_register_ist)</h2>
                <span className="text-xs text-gray-500">Taxable turnover, CGST, SGST, IGST, and total invoice amounts in IST</span>
              </div>
              <button
                type="button"
                onClick={() => exportToCSV(salesRegister, 'GST_Sales_Register')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 shadow-sm"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-600 font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Invoice No</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Customer Name</th>
                    <th className="py-3 px-4">GSTIN</th>
                    <th className="py-3 px-4">State</th>
                    <th className="py-3 px-4 text-right">Taxable (₹)</th>
                    <th className="py-3 px-4 text-right">CGST (₹)</th>
                    <th className="py-3 px-4 text-right">SGST (₹)</th>
                    <th className="py-3 px-4 text-right">IGST (₹)</th>
                    <th className="py-3 px-4 text-right">Total (₹)</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {salesRegister.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-8 text-center text-gray-400">
                        No sales invoices posted in this date range.
                      </td>
                    </tr>
                  ) : (
                    salesRegister.map((s) => (
                      <tr key={s.invoice_id} className="hover:bg-gray-50">
                        <td className="py-3 px-4 font-mono font-bold text-gray-900">{s.invoice_no}</td>
                        <td className="py-3 px-4 text-gray-600">{s.invoice_date}</td>
                        <td className="py-3 px-4 font-semibold text-gray-900">{s.customer_name}</td>
                        <td className="py-3 px-4 font-mono text-gray-600">{s.customer_gstin}</td>
                        <td className="py-3 px-4 text-gray-600">{s.place_of_supply_state_code || s.customer_state_code}</td>
                        <td className="py-3 px-4 text-right font-mono font-semibold">{formatPaiseToRupees(s.taxable_amount_paisa)}</td>
                        <td className="py-3 px-4 text-right font-mono text-gray-600">{formatPaiseToRupees(s.cgst_amount_paisa)}</td>
                        <td className="py-3 px-4 text-right font-mono text-gray-600">{formatPaiseToRupees(s.sgst_amount_paisa)}</td>
                        <td className="py-3 px-4 text-right font-mono text-gray-600">{formatPaiseToRupees(s.igst_amount_paisa)}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-gray-900">{formatPaiseToRupees(s.total_amount_paisa)}</td>
                        <td className="py-3 px-4">
                          <StatusBadge status={s.status} size="sm" />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 2. PURCHASE REGISTER TAB */}
        {activeTab === 'PURCHASES' && (
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-gray-900 text-base">Inward Purchase Register (view_purchase_register_ist)</h2>
                <span className="text-xs text-gray-500">Inward invoices for GSTR-2B ITC verification</span>
              </div>
              <button
                type="button"
                onClick={() => exportToCSV(purchaseRegister, 'Purchase_Register')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 shadow-sm"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-600 font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Invoice No</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Vendor Name</th>
                    <th className="py-3 px-4">GSTIN</th>
                    <th className="py-3 px-4 text-right">Taxable (₹)</th>
                    <th className="py-3 px-4 text-right">GST (₹)</th>
                    <th className="py-3 px-4 text-right">Total (₹)</th>
                    <th className="py-3 px-4">Recorded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {purchaseRegister.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-gray-400">
                        No purchases recorded in this date range.
                      </td>
                    </tr>
                  ) : (
                    purchaseRegister.map((p) => (
                      <tr key={p.invoice_id} className="hover:bg-gray-50">
                        <td className="py-3 px-4 font-mono font-bold text-gray-900">{p.vendor_invoice_no}</td>
                        <td className="py-3 px-4 text-gray-600">{p.invoice_date}</td>
                        <td className="py-3 px-4 font-semibold text-gray-900">{p.vendor_name}</td>
                        <td className="py-3 px-4 font-mono text-gray-600">{p.vendor_gstin}</td>
                        <td className="py-3 px-4 text-right font-mono font-semibold">{formatPaiseToRupees(p.taxable_amount_paisa)}</td>
                        <td className="py-3 px-4 text-right font-mono text-gray-600">{formatPaiseToRupees(p.gst_amount_paisa)}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-gray-900">{formatPaiseToRupees(p.total_amount_paisa)}</td>
                        <td className="py-3 px-4 text-gray-600">{p.created_by_name}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 3. STOCK SUMMARY & VALUATION */}
        {activeTab === 'STOCK' && (
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-gray-900 text-base">Inventory Valuation & Stock Summary (view_stock_summary)</h2>
                <span className="text-xs text-gray-500">FIFO layer totals reconciled with immutable stock ledger</span>
              </div>
              <button
                type="button"
                onClick={() => exportToCSV(stockSummary, 'Stock_Valuation_Summary')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 shadow-sm"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-600 font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Item Code</th>
                    <th className="py-3 px-4">Item Name</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-right">On-Hand Qty</th>
                    <th className="py-3 px-4 text-right">Reserved Qty</th>
                    <th className="py-3 px-4 text-right">Available Qty</th>
                    <th className="py-3 px-4 text-right">Effective Rate (₹)</th>
                    <th className="py-3 px-4 text-right">Total Valuation (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {stockSummary.map((s) => (
                    <tr key={s.item_id} className="hover:bg-gray-50">
                      <td className="py-3 px-4 font-mono font-bold text-gray-900">{s.item_code}</td>
                      <td className="py-3 px-4 font-semibold text-gray-900">{s.item_name}</td>
                      <td className="py-3 px-4 text-gray-500">{s.category}</td>
                      <td className="py-3 px-4 text-right font-bold text-gray-900">
                        {Number(s.on_hand_qty).toFixed(1)} {s.canonical_unit}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-indigo-700">
                        {Number(s.reserved_qty).toFixed(1)} {s.canonical_unit}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-emerald-800">
                        {Number(s.available_qty).toFixed(1)} {s.canonical_unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-gray-600">
                        {formatPaiseToRupees(s.effective_unit_cost_paisa)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-gray-900">
                        {formatPaiseToRupees(s.total_valuation_paisa)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 4. PRODUCTION PERFORMANCE TAB */}
        {activeTab === 'PRODUCTION' && (
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-gray-900 text-base">Production Performance & Batch Costing (view_production_performance_ist)</h2>
                <span className="text-xs text-gray-500">Planned vs actual yield, flagged variances, and direct unit packet costs</span>
              </div>
              <button
                type="button"
                onClick={() => exportToCSV(prodPerf, 'Production_Performance_Register')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 shadow-sm"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-600 font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Run No</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Finished Good</th>
                    <th className="py-3 px-4 text-right">Expected</th>
                    <th className="py-3 px-4 text-right">Actual Output</th>
                    <th className="py-3 px-4 text-right">Yield Variance</th>
                    <th className="py-3 px-4 text-right">Material (₹)</th>
                    <th className="py-3 px-4 text-right">Labour (₹)</th>
                    <th className="py-3 px-4 text-right">Power/Fuel (₹)</th>
                    <th className="py-3 px-4 text-right">Total Batch Cost (₹)</th>
                    <th className="py-3 px-4 text-right">Cost/Pkt (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {prodPerf.map((r) => (
                    <tr key={r.run_id} className="hover:bg-gray-50">
                      <td className="py-3 px-4 font-mono font-bold text-gray-900">{r.run_no}</td>
                      <td className="py-3 px-4 text-gray-600">{r.run_date}</td>
                      <td className="py-3 px-4 font-semibold text-gray-900">{r.finished_good_name}</td>
                      <td className="py-3 px-4 text-right text-gray-600">{r.expected_output_qty} pkts</td>
                      <td className="py-3 px-4 text-right font-bold text-emerald-800">{r.actual_output_qty} pkts</td>
                      <td className="py-3 px-4 text-right">
                        <span className={`px-2 py-0.5 rounded font-bold ${
                          r.is_yield_flagged ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'
                        }`}>
                          {r.yield_variance_percent}%
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-gray-600">{formatPaiseToRupees(r.material_cost_paisa)}</td>
                      <td className="py-3 px-4 text-right font-mono text-gray-600">{formatPaiseToRupees(r.labour_cost_paisa)}</td>
                      <td className="py-3 px-4 text-right font-mono text-gray-600">{formatPaiseToRupees(r.power_fuel_cost_paisa)}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-gray-900">{formatPaiseToRupees(r.total_run_cost_paisa)}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-gray-800">
                        ₹{(r.cost_per_packet_paisa / 100).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 5. CUSTOMER RECEIVABLES & AGEING */}
        {activeTab === 'RECEIVABLES' && (
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-gray-900 text-base">Customer Receivables & Ageing Schedule (view_customer_receivables_aging)</h2>
                <span className="text-xs text-gray-500">Adjusted for credit notes, preserved payments, and refund due derivation</span>
              </div>
              <button
                type="button"
                onClick={() => exportToCSV(receivables, 'Customer_Receivables_Ageing')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 shadow-sm"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-600 font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">State</th>
                    <th className="py-3 px-4 text-right">Total Invoiced (₹)</th>
                    <th className="py-3 px-4 text-right">Credit Notes (₹)</th>
                    <th className="py-3 px-4 text-right">Net Billed (₹)</th>
                    <th className="py-3 px-4 text-right">Total Paid (₹)</th>
                    <th className="py-3 px-4 text-right">Outstanding (₹)</th>
                    <th className="py-3 px-4 text-right">Refund / Credit Due (₹)</th>
                    <th className="py-3 px-4 text-right">0-30 Days</th>
                    <th className="py-3 px-4 text-right">31-60 Days</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {receivables.map((r) => (
                    <tr key={r.customer_id} className="hover:bg-gray-50">
                      <td className="py-3 px-4 font-bold text-gray-900">{r.customer_name}</td>
                      <td className="py-3 px-4 text-gray-600">{r.state_code}</td>
                      <td className="py-3 px-4 text-right font-mono">{formatPaiseToRupees(r.total_invoiced_paisa)}</td>
                      <td className="py-3 px-4 text-right font-mono text-purple-700">{formatPaiseToRupees(r.total_credited_paisa)}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold">{formatPaiseToRupees(r.net_billed_paisa ?? r.net_invoiced_paisa)}</td>
                      <td className="py-3 px-4 text-right font-mono text-emerald-700">{formatPaiseToRupees(r.total_paid_paisa)}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-amber-900 text-sm">
                        {formatPaiseToRupees(r.outstanding_balance_paisa)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-rose-700">
                        {formatPaiseToRupees(r.customer_credit_due_paisa)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-gray-600">{formatPaiseToRupees(r.current_0_30_paisa ?? r.aging_0_30_paisa)}</td>
                      <td className="py-3 px-4 text-right font-mono text-gray-600">{formatPaiseToRupees(r.days_31_60_paisa ?? r.aging_31_60_paisa)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 6. PAYMENT COLLECTIONS REGISTER */}
        {activeTab === 'COLLECTIONS' && (
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-gray-900 text-base">Payment Collections Register (view_payment_collections_ist)</h2>
                <span className="text-xs text-gray-500">Realized cash and bank collections by method and UTR reference</span>
              </div>
              <button
                type="button"
                onClick={() => exportToCSV(collections, 'Payment_Collections_Register')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 shadow-sm"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-600 font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Allocated Invoice</th>
                    <th className="py-3 px-4">Mode</th>
                    <th className="py-3 px-4">UTR / Ref No</th>
                    <th className="py-3 px-4 text-right">Amount Collected (₹)</th>
                    <th className="py-3 px-4">Recorded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {collections.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-gray-400">
                        No collections recorded in this date range.
                      </td>
                    </tr>
                  ) : (
                    collections.map((c) => (
                      <tr key={c.payment_id} className="hover:bg-gray-50">
                        <td className="py-3 px-4 text-gray-600">{c.payment_date}</td>
                        <td className="py-3 px-4 font-semibold text-gray-900">{c.customer_name}</td>
                        <td className="py-3 px-4 font-mono font-bold text-gray-800">{c.invoice_no || 'Unallocated'}</td>
                        <td className="py-3 px-4 font-semibold text-blue-700">{c.payment_mode}</td>
                        <td className="py-3 px-4 font-mono text-gray-600">{c.reference_no}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700 text-sm">
                          {formatPaiseToRupees(c.amount_paisa)}
                        </td>
                        <td className="py-3 px-4 text-gray-600">{c.recorded_by_name}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

      </main>
    </RoleGuard>
  );
}
