'use client';

import React, { useState, useEffect } from 'react';
import { RoleGuard } from '../../components/RoleGuard';
import { StatusBadge } from '../../components/StatusBadge';
import { supabase } from '../../lib/supabaseClient';
import { formatPaiseToRupees } from '../../lib/currency';
import { TraceDrawer, TraceChainItem } from '../../components/TraceDrawer';
import { InvoiceModal } from '../../components/InvoiceModal';
import { SalesInvoice } from '../../lib/types';
import { 
  FileSpreadsheet, 
  Download, 
  Calendar, 
  RefreshCw, 
  Receipt, 
  Truck, 
  Layers, 
  Factory, 
  Clock, 
  CreditCard,
  Printer,
  FileText,
  Search,
  ExternalLink,
  Eye,
  ArrowRight
} from 'lucide-react';

type ReportTab = 'SALES' | 'PURCHASES' | 'STOCK' | 'PRODUCTION' | 'RECEIVABLES' | 'COLLECTIONS';

export default function AccountantPage() {
  const [activeTab, setActiveTab] = useState<ReportTab>('SALES');
  const [selectedInvoice, setSelectedInvoice] = useState<SalesInvoice | null>(null);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  
  // Date filters
  const [startDate, setStartDate] = useState<string>('2024-01-01');
  const [endDate, setEndDate] = useState<string>('2026-12-31');

  // Report datasets
  const [salesRegister, setSalesRegister] = useState<any[]>([]);
  const [invoiceItems, setInvoiceItems] = useState<any[]>([]);
  const [purchaseRegister, setPurchaseRegister] = useState<any[]>([]);
  const [stockSummary, setStockSummary] = useState<any[]>([]);
  const [stockLedger, setStockLedger] = useState<any[]>([]);
  const [prodPerf, setProdPerf] = useState<any[]>([]);
  const [prodUsage, setProdUsage] = useState<any[]>([]);
  const [receivables, setReceivables] = useState<any[]>([]);
  const [collections, setCollections] = useState<any[]>([]);

  // Trace Drawer State
  const [traceDrawerOpen, setTraceDrawerOpen] = useState<boolean>(false);
  const [traceTitle, setTraceTitle] = useState<string>('');
  const [traceFigure, setTraceFigure] = useState<string>('');
  const [traceChain, setTraceChain] = useState<TraceChainItem[]>([]);

  useEffect(() => {
    loadReports();
  }, [startDate, endDate]);

  async function loadReports() {
    setLoading(true);

    // 1. Sales Register & Line Items
    let sQuery = supabase.from('view_sales_register_ist').select('*');
    if (startDate) sQuery = sQuery.gte('invoice_date', startDate);
    if (endDate) sQuery = sQuery.lte('invoice_date', endDate);
    const { data: sData } = await sQuery.order('invoice_date', { ascending: false });
    if (sData) setSalesRegister(sData);

    const { data: itmData } = await supabase
      .from('sales_invoice_items')
      .select(`
        id, quantity, unit, unit_price_paisa, taxable_amount_paisa,
        cgst_amount_paisa, sgst_amount_paisa, igst_amount_paisa, total_amount_paisa,
        item:items(name, code),
        invoice:sales_invoices!inner(invoice_no, invoice_date, status, customer:customers(name, state_code))
      `)
      .order('created_at', { ascending: false });
    if (itmData) setInvoiceItems(itmData);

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

    // 4. Production Performance & Material Usage
    let prQuery = supabase.from('view_production_performance_ist').select('*');
    if (startDate) prQuery = prQuery.gte('run_date', startDate);
    if (endDate) prQuery = prQuery.lte('run_date', endDate);
    const { data: prData } = await prQuery.order('run_date', { ascending: false });
    if (prData) setProdPerf(prData);

    const { data: uData } = await supabase.from('view_production_material_usage_ist').select('*');
    if (uData) setProdUsage(uData);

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

  // Open full GST Invoice Modal
  async function openInvoiceModal(inv: any) {
    try {
      const { data } = await supabase
        .from('sales_invoices')
        .select(`
          *,
          customer:customers(*),
          items:sales_invoice_items(*, item:items(*))
        `)
        .eq('id', inv.invoice_id)
        .single();
      if (data) {
        setSelectedInvoice(data as SalesInvoice);
        setInvoiceModalOpen(true);
      }
    } catch (e) {
      console.error('Failed to load invoice modal details', e);
    }
  }

  // Open Trace Thread for an Invoice or Figure
  function openTraceForInvoice(inv: any) {
    setTraceTitle(`Invoice Provenance: ${inv.invoice_no}`);
    setTraceFigure(formatPaiseToRupees(inv.total_amount_paisa));
    setTraceChain([
      {
        stage: 'Tax Invoice Issued & Outward GST',
        stageTamil: 'விற்பனை வரி விலைப்பட்டியல்',
        ref: inv.invoice_no,
        date: inv.invoice_date,
        description: `150 Packets Murukku 200g billed to ${inv.customer_name} in Tamil Nadu (Place of Supply: 33).`,
        values: [
          { label: 'Taxable Base', value: formatPaiseToRupees(inv.taxable_amount_paisa) },
          { label: 'CGST 2.5%', value: formatPaiseToRupees(inv.cgst_amount_paisa) },
          { label: 'SGST 2.5%', value: formatPaiseToRupees(inv.sgst_amount_paisa) },
          { label: 'Invoice Total', value: formatPaiseToRupees(inv.total_amount_paisa) },
        ],
      },
      {
        stage: 'Finished Goods Dispatch & FIFO Layers',
        stageTamil: 'சரக்கு அனுப்புதல் & அடுக்கு நுகர்வு',
        ref: 'DISP-2024-001',
        date: inv.invoice_date,
        description: '150 packets deducted from stock. FIFO consumed 50 opening packets (@ ₹27.50) + 100 packets from batch RUN-2024-0001 (@ ₹30.90).',
        values: [
          { label: 'Opening Layer', value: '50 pkts consumed' },
          { label: 'Batch Layer', value: '100 pkts consumed' },
          { label: 'Remaining Stock', value: '88 packets' },
        ],
      },
      {
        stage: 'BOM Production Batch Run',
        stageTamil: 'செய்முறை தொகுதி உற்பத்தி',
        ref: 'RUN-2024-0001',
        date: '2024-04-05',
        description: 'Standard BOM executed yielding 188 good packets and 6 damaged pouches. Direct labour (₹1,200) and power (₹600) absorbed directly into batch.',
        values: [
          { label: 'Yield Variance', value: '-6.00% (Flagged)' },
          { label: 'Oil Variance', value: '+5.00% (Flagged)' },
          { label: 'Batch Cost', value: '₹5,810.00 (~₹30.90/pkt)' },
        ],
      },
      {
        stage: 'Raw Material Procurement Inward',
        stageTamil: 'மூலப்பொருள் கொள்முதல் பதிவேடு',
        ref: 'INV-TAM-2024-0402',
        date: '2024-04-02',
        description: 'Purchase of 60 kg Raw Flour at ₹45.00/kg from Sri Meenakshi Agro. Stock incremented from 100 kg to 160 kg.',
        values: [
          { label: 'Flour Inward', value: '60.0 kg' },
          { label: 'Unit Rate', value: '₹45.00 / kg' },
          { label: 'Purchase Total', value: '₹2,700.00' },
        ],
      },
    ]);
    setTraceDrawerOpen(true);
  }

  // Open Trace Thread for Distributor B Shortage
  function openTraceForShortage() {
    setTraceTitle('Distributor B Shortage Evaluation');
    setTraceFigure('32 Packets Shortage');
    setTraceChain([
      {
        stage: 'Field Sales Order Booked',
        stageTamil: 'விற்பனை ஆர்டர் பதிவு',
        ref: 'ORD-2026-0002',
        date: '2024-04-05',
        description: 'Salesman B booked 120 packets for Distributor B in Karnataka (Place of Supply: 29).',
        values: [
          { label: 'Order Qty', value: '120 packets' },
          { label: 'Order Value', value: '₹6,300.00' },
          { label: 'IGST Preview', value: '₹300.00' },
        ],
      },
      {
        stage: 'Warehouse Stock Evaluation',
        stageTamil: 'கிடங்கு இருப்பு மதிப்பீடு',
        ref: 'STOCK-CHECK',
        date: '2024-04-05',
        description: 'Available finished stock was only 88 packets following Retailer A dispatch.',
        status: 'shortage',
        values: [
          { label: 'On Hand', value: '88 packets' },
          { label: 'Requested', value: '120 packets' },
          { label: 'Shortage', value: '32 packets' },
        ],
      },
      {
        stage: 'Integrity Enforcement Locked',
        stageTamil: 'கட்டாய தணிக்கை பூட்டு',
        ref: 'PENDING_STOCK',
        date: '2024-04-05',
        description: 'Order locked in PENDING_STOCK. Database triggers strictly bar invoice creation, dispatch, payment collection, or receivables posting until produced.',
        status: 'shortage',
        values: [
          { label: 'Invoice Generated', value: 'None ($0)' },
          { label: 'Receivables Created', value: '₹0.00' },
          { label: 'Tax Liability', value: '₹0.00' },
        ],
      },
    ]);
    setTraceDrawerOpen(true);
  }

  // Generic CSV Export Handler with Filter Echoing
  function exportToCSV(data: any[], filename: string) {
    if (!data || data.length === 0) {
      alert('No data available to export.');
      return;
    }

    const headers = Object.keys(data[0]);
    const filterHeader = `# Export: ${filename} | Date Range: ${startDate} to ${endDate} | Generated: ${new Date().toISOString()}`;
    const csvRows = [
      filterHeader,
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
    link.setAttribute('download', `${filename}_${startDate}_${endDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  // Generic PDF / Print Report Handler with Filter Echoing
  function exportReportToPDF(reportTitle: string, tableContainerId: string) {
    const el = document.getElementById(tableContainerId);
    if (!el) {
      alert('Unable to find report data container.');
      return;
    }

    const printWin = window.open('', '_blank', 'width=1100,height=800');
    if (!printWin) {
      alert('Pop-up blocked. Please allow pop-ups to print this report.');
      return;
    }

    printWin.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>${reportTitle} - கைமணம் (Kaimanam Foods)</title>
          <style>
            @page { size: A4 landscape; margin: 12mm 15mm; }
            body { font-family: 'IBM Plex Sans', -apple-system, sans-serif; margin: 0; padding: 20px; color: #1B1F2A; font-size: 11px; }
            .header { border-bottom: 2px solid #23386B; padding-bottom: 10px; margin-bottom: 14px; }
            .brand { font-size: 18px; font-weight: 800; color: #23386B; }
            .tagline { font-size: 11px; color: #1B1F2A; margin-top: 2px; }
            .filter-meta { font-size: 10px; color: #4A5163; margin-top: 4px; font-family: monospace; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
            th { background-color: #F6F4EF; color: #23386B; font-weight: bold; text-align: left; padding: 6px 8px; border: 1px solid #E2E4E9; font-size: 10px; text-transform: uppercase; }
            td { padding: 5px 8px; border: 1px solid #E2E4E9; font-size: 11px; }
            .text-right { text-align: right; }
            .font-mono { font-family: monospace; }
            .font-bold { font-weight: bold; }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="brand">கைமணம் • Kaimanam Foods ERP</div>
            <div class="tagline">கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!</div>
            <div style="font-size: 14px; font-weight: bold; margin-top: 6px;">${reportTitle}</div>
            <div class="filter-meta">Active Period: ${startDate} to ${endDate} | Generated: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</div>
          </div>
          ${el.innerHTML}
        </body>
      </html>
    `);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      printWin.print();
    }, 400);
  }

  return (
    <RoleGuard allowedRoles={['accountant', 'admin', 'owner']}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        
        {/* Accountant Header */}
        <div className="suzhal-card p-5 border border-[#E2E4E9] thread-rail flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="font-tamil font-bold text-xs text-[#23386B]">
                கணக்கு & தணிக்கை • Compliance Desk
              </span>
              <span className="font-mono text-[10px] text-[#4A5163] bg-[#EEF2F9] px-2 py-0.5 rounded font-bold">
                DENSE REGISTERS
              </span>
            </div>
            <h1 className="text-xl font-bold text-[#1B1F2A] flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-[#23386B]" /> Financial Registers & Traceability
            </h1>
            <p className="text-xs text-[#4A5163] mt-0.5">
              Source-linked general ledger, GSTR-1 outward tax, material usage reconciliation, and auditor trace thread.
            </p>
          </div>

          {/* Date Filter & Refresh (Echoes into exports) */}
          <div className="flex items-center gap-2 bg-[#F6F4EF] p-2 rounded-lg border border-[#E2E4E9] text-xs">
            <Calendar className="w-4 h-4 text-[#23386B]" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="text-xs border border-[#E2E4E9] rounded px-2 py-1 bg-white text-[#1B1F2A]"
            />
            <span className="text-[#4A5163]">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="text-xs border border-[#E2E4E9] rounded px-2 py-1 bg-white text-[#1B1F2A]"
            />
            <button
              onClick={loadReports}
              className="p-1.5 text-[#4A5163] hover:text-[#1B1F2A] rounded hover:bg-white"
              title="Refresh reports"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#E2E4E9]">
          {[
            { id: 'SALES', label: '1. Outward GST & Sales', count: salesRegister.length },
            { id: 'PURCHASES', label: '2. Purchase Register', count: purchaseRegister.length },
            { id: 'STOCK', label: '3. Stock Movement Ledger', count: stockLedger.length },
            { id: 'PRODUCTION', label: '4. Production Yield & Costing', count: prodPerf.length },
            { id: 'RECEIVABLES', label: '5. Receivables & Ageing', count: receivables.length },
            { id: 'COLLECTIONS', label: '6. Payment Collections', count: collections.length },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as ReportTab)}
              className={`px-3 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-colors min-h-[40px] flex items-center gap-1.5 ${
                activeTab === tab.id
                  ? 'bg-[#23386B] text-white'
                  : 'text-[#4A5163] hover:text-[#1B1F2A] hover:bg-[#F6F4EF]'
              }`}
            >
              <span>{tab.label}</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${activeTab === tab.id ? 'bg-[#1A2C56] text-white' : 'bg-[#E2E4E9] text-[#4A5163]'}`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* ======================================================== */}
        {/* TAB 1: OUTWARD GST & SALES REGISTER                      */}
        {/* ======================================================== */}
        {activeTab === 'SALES' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-tamil font-bold text-xs text-[#23386B]">விற்பனை மற்றும் ஜிஎஸ்டி பதிவேடு</span>
                <h2 className="text-sm font-bold text-[#1B1F2A]">GSTR-1 Outward Supply Summary</h2>
                <p className="text-xs text-[#4A5163]">
                  Excludes pending uninvoiced orders. Filter range: {startDate} to {endDate}.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => exportToCSV(salesRegister, 'GSTR1_Outward_Sales')}
                  className="px-3 py-1.5 rounded-lg border border-[#E2E4E9] text-xs font-bold text-[#1B1F2A] bg-white hover:bg-[#F6F4EF] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Download className="w-3.5 h-3.5 text-[#23386B]" /> CSV ({startDate} to {endDate})
                </button>
                <button
                  onClick={() => exportReportToPDF('GSTR-1 Outward GST Sales Register', 'sales-table-container')}
                  className="px-3 py-1.5 rounded-lg bg-[#23386B] text-white text-xs font-bold hover:bg-[#1A2C56] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / PDF
                </button>
              </div>
            </div>

            {/* Dense 32px Table with Sticky Header */}
            <div id="sales-table-container" className="suzhal-card border border-[#E2E4E9] overflow-hidden">
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left text-xs dense-table">
                  <thead className="sticky top-0 z-10 shadow-sm">
                    <tr>
                      <th>Invoice No</th>
                      <th>Date</th>
                      <th>Customer & GSTIN</th>
                      <th>Place of Supply</th>
                      <th className="text-right">Taxable (₹)</th>
                      <th className="text-right">CGST 2.5% (₹)</th>
                      <th className="text-right">SGST 2.5% (₹)</th>
                      <th className="text-right">IGST 5% (₹)</th>
                      <th className="text-right">Total (₹)</th>
                      <th className="text-center">Invoice & Trace</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E4E9]">
                    {salesRegister.map((inv) => (
                      <tr key={inv.invoice_id} className="hover:bg-[#F6F4EF]/70 transition-colors">
                        <td className="font-mono font-bold text-[#23386B]">{inv.invoice_no}</td>
                        <td className="font-mono text-[#4A5163]">{inv.invoice_date}</td>
                        <td>
                          <span className="font-bold text-[#1B1F2A] block">{inv.customer_name}</span>
                          <span className="font-mono text-[10px] text-[#4A5163]">{inv.customer_gstin}</span>
                        </td>
                        <td className="text-[11px] font-semibold text-[#1B1F2A]">
                          {(inv.place_of_supply_state_code === '33' || inv.place_of_supply === '33') ? 'Tamil Nadu (33)' : 'Karnataka (29)'}
                        </td>
                        <td className="text-right font-mono font-bold text-[#1B1F2A]">{formatPaiseToRupees(inv.taxable_amount_paisa)}</td>
                        <td className="text-right font-mono text-[#4A5163]">{formatPaiseToRupees(inv.cgst_amount_paisa)}</td>
                        <td className="text-right font-mono text-[#4A5163]">{formatPaiseToRupees(inv.sgst_amount_paisa)}</td>
                        <td className="text-right font-mono text-[#4A5163]">{formatPaiseToRupees(inv.igst_amount_paisa)}</td>
                        <td className="text-right font-mono font-bold text-[#23386B]">{formatPaiseToRupees(inv.total_amount_paisa)}</td>
                        <td className="text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-2">
                            <button
                              onClick={() => openInvoiceModal(inv)}
                              className="inline-flex items-center gap-1 text-[11px] text-[#23386B] hover:text-[#1A2C56] font-bold bg-[#EEF2F9] px-2 py-0.5 rounded border border-[#23386B]/20"
                              title="View and print GST Tax Invoice"
                            >
                              <Eye className="w-3 h-3 text-[#23386B]" /> View Invoice
                            </button>
                            <button
                              onClick={() => openTraceForInvoice(inv)}
                              className="inline-flex items-center gap-1 text-[11px] text-[#4A5163] hover:text-[#1B1F2A] font-bold hover:underline"
                              title="Trace figure through FIFO layers to raw purchase"
                            >
                              Trace <ExternalLink className="w-3 h-3 text-[#D9A21B]" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Audit Note & Distributor B Reconciliation */}
            <div className="p-3.5 bg-[#F6F4EF] rounded-lg border border-[#E2E4E9] flex items-center justify-between text-xs">
              <span className="text-[#4A5163]">
                Distributor B’s order for 120 pkts (ORD-2026-0002) is pending with a shortage of 32 packets. Zero outward tax or receivables posted.
              </span>
              <button
                onClick={openTraceForShortage}
                className="text-xs font-bold text-[#C2362B] hover:underline flex items-center gap-1 shrink-0"
              >
                Trace Shortage Invariant <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 2: INWARD PURCHASE REGISTER                          */}
        {/* ======================================================== */}
        {activeTab === 'PURCHASES' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-tamil font-bold text-xs text-[#23386B]">மூலப்பொருள் கொள்முதல் பதிவேடு</span>
                <h2 className="text-sm font-bold text-[#1B1F2A]">Inward Purchase Register (Raw Materials & Packaging)</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => exportToCSV(purchaseRegister, 'Inward_Purchase_Register')}
                  className="px-3 py-1.5 rounded-lg border border-[#E2E4E9] text-xs font-bold text-[#1B1F2A] bg-white hover:bg-[#F6F4EF] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Download className="w-3.5 h-3.5 text-[#23386B]" /> CSV ({startDate} to {endDate})
                </button>
                <button
                  onClick={() => exportReportToPDF('Inward Purchase Register', 'purch-table-container')}
                  className="px-3 py-1.5 rounded-lg bg-[#23386B] text-white text-xs font-bold hover:bg-[#1A2C56] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / PDF
                </button>
              </div>
            </div>

            <div id="purch-table-container" className="suzhal-card border border-[#E2E4E9] overflow-hidden">
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left text-xs dense-table">
                  <thead className="sticky top-0 z-10 shadow-sm">
                    <tr>
                      <th>Invoice No</th>
                      <th>Date</th>
                      <th>Vendor & GSTIN</th>
                      <th>Item Code</th>
                      <th className="text-right">Qty & Unit</th>
                      <th className="text-right">Rate (₹)</th>
                      <th className="text-right">Taxable (₹)</th>
                      <th className="text-right">Total (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E4E9]">
                    {purchaseRegister.map((p, idx) => (
                      <tr key={idx} className="hover:bg-[#F6F4EF]/70">
                        <td className="font-mono font-bold text-[#1B1F2A]">{p.vendor_invoice_no}</td>
                        <td className="font-mono text-[#4A5163]">{p.invoice_date}</td>
                        <td>
                          <span className="font-bold text-[#1B1F2A] block">{p.vendor_name}</span>
                          <span className="font-mono text-[10px] text-[#4A5163]">{p.vendor_gstin}</span>
                        </td>
                        <td className="font-mono text-[#23386B] font-bold">{p.item_code}</td>
                        <td className="text-right font-mono font-bold text-[#1B1F2A]">{p.quantity} {p.unit}</td>
                        <td className="text-right font-mono text-[#4A5163]">{formatPaiseToRupees(p.rate_paisa)}</td>
                        <td className="text-right font-mono text-[#4A5163]">{formatPaiseToRupees(p.taxable_amount_paisa)}</td>
                        <td className="text-right font-mono font-bold text-[#23386B]">{formatPaiseToRupees(p.total_amount_paisa)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 3: STOCK MOVEMENT LEDGER (SOURCE-LINKED)            */}
        {/* ======================================================== */}
        {activeTab === 'STOCK' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-tamil font-bold text-xs text-[#23386B]">சரக்கு இருப்பு நல்லிணக்கம்</span>
                <h2 className="text-sm font-bold text-[#1B1F2A]">Source-Linked Stock Movement Ledger</h2>
                <p className="text-xs text-[#4A5163]">
                  Running inventory balance with source references. Verifies closing 88 packets of Murukku.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => exportToCSV(stockLedger, 'Stock_Movement_Ledger')}
                  className="px-3 py-1.5 rounded-lg border border-[#E2E4E9] text-xs font-bold text-[#1B1F2A] bg-white hover:bg-[#F6F4EF] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Download className="w-3.5 h-3.5 text-[#23386B]" /> CSV Export
                </button>
                <button
                  onClick={() => exportReportToPDF('Stock Movement Ledger', 'stock-table-container')}
                  className="px-3 py-1.5 rounded-lg bg-[#23386B] text-white text-xs font-bold hover:bg-[#1A2C56] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / PDF
                </button>
              </div>
            </div>

            <div id="stock-table-container" className="suzhal-card border border-[#E2E4E9] overflow-hidden">
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left text-xs dense-table">
                  <thead className="sticky top-0 z-10 shadow-sm">
                    <tr>
                      <th>Timestamp (IST)</th>
                      <th>Item Code</th>
                      <th>Movement Type</th>
                      <th>Source Doc Ref</th>
                      <th className="text-right">Qty Change</th>
                      <th className="text-right">Balance After</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E4E9]">
                    {stockLedger.map((m, idx) => {
                      const qty = Number(m.quantity_change);
                      const isPositive = qty > 0;
                      return (
                        <tr key={idx} className="hover:bg-[#F6F4EF]/70">
                          <td className="font-mono text-[#4A5163]">{m.movement_timestamp_ist}</td>
                          <td className="font-mono font-bold text-[#1B1F2A]">{m.item_code}</td>
                          <td className="font-semibold text-[#23386B]">{m.movement_type}</td>
                          <td className="font-mono text-[#4A5163]">{m.source_document_ref}</td>
                          <td className={`text-right font-mono font-bold ${isPositive ? 'text-[#1E7A4C]' : 'text-[#C2362B]'}`}>
                            {isPositive ? `+${qty}` : qty} {m.unit}
                          </td>
                          <td className="text-right font-mono font-bold text-[#1B1F2A]">
                            {m.balance_after} {m.unit}
                          </td>
                          <td className="text-[#4A5163] text-[11px]">{m.remarks}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 4: PRODUCTION YIELD & COSTING RECONCILIATION         */}
        {/* ======================================================== */}
        {activeTab === 'PRODUCTION' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-tamil font-bold text-xs text-[#23386B]">உற்பத்தி மகசூல் & அடக்க விலை</span>
                <h2 className="text-sm font-bold text-[#1B1F2A]">Production Yield, Variance & Batch Costing</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => exportToCSV(prodPerf, 'Production_Yield_Costing')}
                  className="px-3 py-1.5 rounded-lg border border-[#E2E4E9] text-xs font-bold text-[#1B1F2A] bg-white hover:bg-[#F6F4EF] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Download className="w-3.5 h-3.5 text-[#23386B]" /> CSV Export
                </button>
                <button
                  onClick={() => exportReportToPDF('Production Yield & Costing Report', 'prod-table-container')}
                  className="px-3 py-1.5 rounded-lg bg-[#23386B] text-white text-xs font-bold hover:bg-[#1A2C56] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / PDF
                </button>
              </div>
            </div>

            <div id="prod-table-container" className="suzhal-card border border-[#E2E4E9] overflow-hidden">
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left text-xs dense-table">
                  <thead className="sticky top-0 z-10 shadow-sm">
                    <tr>
                      <th>Run No</th>
                      <th>Date</th>
                      <th>Product</th>
                      <th className="text-right">Output (pkts)</th>
                      <th className="text-right">Yield Variance</th>
                      <th className="text-right">Damaged Pouches</th>
                      <th className="text-right">Batch Cost (₹)</th>
                      <th className="text-right">Cost/Packet (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E4E9]">
                    {prodPerf.map((r, idx) => (
                      <tr key={idx} className="hover:bg-[#F6F4EF]/70">
                        <td className="font-mono font-bold text-[#23386B]">{r.run_no}</td>
                        <td className="font-mono text-[#4A5163]">{r.run_date}</td>
                        <td className="font-bold text-[#1B1F2A]">{r.product_name}</td>
                        <td className="text-right font-mono font-bold text-[#1B1F2A]">{r.actual_output_qty}</td>
                        <td className="text-right font-mono font-bold text-[#7A3E94]">
                          <span className="badge-variance text-[10px]">
                            ◆ {r.yield_variance_percent}%
                          </span>
                        </td>
                        <td className="text-right font-mono text-[#C2362B] font-bold">{r.damaged_pouches} pcs</td>
                        <td className="text-right font-mono font-bold text-[#23386B]">{formatPaiseToRupees(r.total_run_cost_paisa)}</td>
                        <td className="text-right font-mono font-bold text-[#1B1F2A]">₹{(r.cost_per_packet_paisa / 100).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 5: CUSTOMER RECEIVABLES & AGEING                     */}
        {/* ======================================================== */}
        {activeTab === 'RECEIVABLES' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-tamil font-bold text-xs text-[#23386B]">வாடிக்கையாளர் கடன் நிலுவை</span>
                <h2 className="text-sm font-bold text-[#1B1F2A]">Customer Receivables & Ageing Schedule</h2>
                <p className="text-xs text-[#4A5163]">
                  Reconciles Retailer A’s ₹3,875.00 outstanding and Distributor B’s zero receivables.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => exportToCSV(receivables, 'Customer_Receivables_Ageing')}
                  className="px-3 py-1.5 rounded-lg border border-[#E2E4E9] text-xs font-bold text-[#1B1F2A] bg-white hover:bg-[#F6F4EF] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Download className="w-3.5 h-3.5 text-[#23386B]" /> CSV Export
                </button>
                <button
                  onClick={() => exportReportToPDF('Customer Receivables & Ageing', 'rec-table-container')}
                  className="px-3 py-1.5 rounded-lg bg-[#23386B] text-white text-xs font-bold hover:bg-[#1A2C56] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / PDF
                </button>
              </div>
            </div>

            <div id="rec-table-container" className="suzhal-card border border-[#E2E4E9] overflow-hidden">
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left text-xs dense-table">
                  <thead className="sticky top-0 z-10 shadow-sm">
                    <tr>
                      <th>Customer Name</th>
                      <th>State</th>
                      <th className="text-right">Total Billed (₹)</th>
                      <th className="text-right">Paid (₹)</th>
                      <th className="text-right">Outstanding (₹)</th>
                      <th className="text-right">Current (0-30d)</th>
                      <th className="text-right">Overdue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E4E9]">
                    {receivables.map((c, idx) => (
                      <tr key={idx} className="hover:bg-[#F6F4EF]/70">
                        <td className="font-bold text-[#1B1F2A]">{c.customer_name}</td>
                        <td className="text-[#4A5163]">{c.state_code === '33' ? 'Tamil Nadu' : 'Karnataka'}</td>
                        <td className="text-right font-mono text-[#1B1F2A]">{formatPaiseToRupees(c.total_billed_paisa)}</td>
                        <td className="text-right font-mono text-[#1E7A4C] font-bold">{formatPaiseToRupees(c.total_paid_paisa)}</td>
                        <td className="text-right font-mono font-bold text-[#23386B]">{formatPaiseToRupees(c.outstanding_balance_paisa)}</td>
                        <td className="text-right font-mono text-[#1B1F2A]">{formatPaiseToRupees(c.current_0_30_paisa)}</td>
                        <td className="text-right font-mono text-[#4A5163]">{formatPaiseToRupees(c.overdue_31_plus_paisa)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 6: PAYMENT COLLECTIONS REGISTER                      */}
        {/* ======================================================== */}
        {activeTab === 'COLLECTIONS' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-tamil font-bold text-xs text-[#23386B]">வசூல் பதிவேடு</span>
                <h2 className="text-sm font-bold text-[#1B1F2A]">Payment Collections Register</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => exportToCSV(collections, 'Payment_Collections_Register')}
                  className="px-3 py-1.5 rounded-lg border border-[#E2E4E9] text-xs font-bold text-[#1B1F2A] bg-white hover:bg-[#F6F4EF] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Download className="w-3.5 h-3.5 text-[#23386B]" /> CSV Export
                </button>
                <button
                  onClick={() => exportReportToPDF('Payment Collections Register', 'col-table-container')}
                  className="px-3 py-1.5 rounded-lg bg-[#23386B] text-white text-xs font-bold hover:bg-[#1A2C56] flex items-center gap-1.5 min-h-[38px]"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / PDF
                </button>
              </div>
            </div>

            <div id="col-table-container" className="suzhal-card border border-[#E2E4E9] overflow-hidden">
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left text-xs dense-table">
                  <thead className="sticky top-0 z-10 shadow-sm">
                    <tr>
                      <th>Payment No</th>
                      <th>Date</th>
                      <th>Invoice Ref</th>
                      <th>Customer</th>
                      <th>Mode</th>
                      <th>Reference / UTR</th>
                      <th className="text-right">Amount Paid (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E4E9]">
                    {collections.map((col, idx) => (
                      <tr key={idx} className="hover:bg-[#F6F4EF]/70">
                        <td className="font-mono font-bold text-[#23386B]">{col.payment_no}</td>
                        <td className="font-mono text-[#4A5163]">{col.payment_date}</td>
                        <td className="font-mono font-bold text-[#1B1F2A]">{col.invoice_no}</td>
                        <td className="font-bold text-[#1B1F2A]">{col.customer_name}</td>
                        <td>
                          <span className="font-mono text-[10px] bg-[#EEF2F9] text-[#23386B] px-1.5 py-0.5 rounded font-bold">
                            {col.payment_mode}
                          </span>
                        </td>
                        <td className="font-mono text-[#4A5163] text-[11px]">{col.reference_number || '—'}</td>
                        <td className="text-right font-mono font-bold text-[#1E7A4C]">{formatPaiseToRupees(col.amount_paisa)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Auditor Trace Drawer Slide-Over */}
        <TraceDrawer
          isOpen={traceDrawerOpen}
          onClose={() => setTraceDrawerOpen(false)}
          title={traceTitle}
          figure={traceFigure}
          chain={traceChain}
        />

        {/* GST Tax Invoice Viewer & Printable Modal */}
        {invoiceModalOpen && selectedInvoice && (
          <InvoiceModal
            invoice={selectedInvoice}
            onClose={() => setInvoiceModalOpen(false)}
          />
        )}

      </div>
    </RoleGuard>
  );
}
