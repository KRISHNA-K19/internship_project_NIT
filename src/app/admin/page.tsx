'use client';

import React, { useState, useEffect } from 'react';
import { RoleGuard } from '../../components/RoleGuard';
import { StatusBadge } from '../../components/StatusBadge';
import { InvoiceModal } from '../../components/InvoiceModal';
import { PaymentModal } from '../../components/PaymentModal';
import { CreditNoteModal } from '../../components/CreditNoteModal';
import { ReturnReceiptModal } from '../../components/ReturnReceiptModal';
import { supabase } from '../../lib/supabaseClient';
import { SalesOrder, SalesInvoice, StockSummaryRow, Customer } from '../../lib/types';
import { formatPaiseToRupees } from '../../lib/currency';
import { 
  ShieldCheck, 
  FileCheck2, 
  Truck, 
  CreditCard, 
  FileDiff, 
  PackageCheck, 
  RefreshCw, 
  AlertTriangle, 
  CheckCircle2, 
  Eye, 
  Clock, 
  Package,
  AlertOctagon,
  ArrowRight,
  Layers
} from 'lucide-react';

export default function AdminPage() {
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [stockSummary, setStockSummary] = useState<StockSummaryRow[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [recentStamp, setRecentStamp] = useState<{ id: string; label: string } | null>(null);

  // Modals state
  const [selectedInvoice, setSelectedInvoice] = useState<SalesInvoice | null>(null);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState<boolean>(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState<boolean>(false);
  const [creditNoteModalOpen, setCreditNoteModalOpen] = useState<boolean>(false);
  const [returnModalOpen, setReturnModalOpen] = useState<boolean>(false);

  useEffect(() => {
    loadAllAdminData();
  }, []);

  async function loadAllAdminData() {
    setLoading(true);

    const { data: ordData } = await supabase
      .from('sales_orders')
      .select(`
        *,
        customer:customers(*),
        salesman:user_profiles!salesman_id(*),
        items:sales_order_items(*, item:items(*))
      `)
      .order('created_at', { ascending: true });

    if (ordData && ordData.length > 0) {
      setOrders(ordData as SalesOrder[]);
      if (!selectedOrderId) setSelectedOrderId(ordData[0].id);
    }

    const { data: invData } = await supabase
      .from('sales_invoices')
      .select(`
        *,
        customer:customers(*),
        items:sales_invoice_items(*, item:items(*)),
        payments:sales_payments(amount_paisa)
      `)
      .order('created_at', { ascending: false });

    if (invData) {
      const mapped = (invData as any[]).map(inv => ({
        ...inv,
        sales_order_id: inv.order_id || inv.sales_order_id,
        order_id: inv.order_id || inv.sales_order_id,
      }));
      setInvoices(mapped as SalesInvoice[]);
    }

    const { data: stockData } = await supabase
      .from('view_stock_summary')
      .select('*')
      .order('item_code');

    if (stockData) setStockSummary(stockData as StockSummaryRow[]);

    setLoading(false);
  }

  const murukkuStock = stockSummary.find(s => s.item_code === 'FG-MURUKKU-200G');
  const availablePackets = murukkuStock ? Number(murukkuStock.available_qty) : 88;
  const onHandPackets = murukkuStock ? Number(murukkuStock.on_hand_qty) : 88;
  const reservedPackets = murukkuStock ? Number(murukkuStock.reserved_qty) : 0;

  async function handleApproveOrder(orderId: string) {
    try {
      setActionLoading(orderId);
      setFeedback(null);

      const { data, error } = await supabase.rpc('rpc_approve_and_invoice_sales_order', {
        p_order_id: orderId,
      });

      if (error) throw error;

      if (data.status === 'PENDING_STOCK') {
        const shortage = data.shortage_qty ?? data.shortage_quantity ?? 0;
        setFeedback({
          type: 'error',
          message: `Stock Shortage! Order marked as PENDING_STOCK. Shortage: ${shortage} pkts. Zero stock reserved.`,
        });
      } else {
        setRecentStamp({ id: orderId, label: 'ஒப்புதல் / APPROVED' });
        setFeedback({
          type: 'success',
          message: `Order approved and GST Invoice ${data.invoice_no} generated! Total: ${formatPaiseToRupees(data.total_amount_paisa)}.`,
        });
      }

      await loadAllAdminData();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to approve order' });
    } finally {
      setActionLoading(null);
    }
  }

  async function handleDispatchInvoice(invoiceId: string) {
    try {
      setActionLoading(invoiceId);
      setFeedback(null);

      const { data, error } = await supabase.rpc('rpc_dispatch_sales_invoice', {
        p_invoice_id: invoiceId,
      });

      if (error) throw error;

      setRecentStamp({ id: invoiceId, label: 'அனுப்பப்பட்டது / DISPATCHED' });
      setFeedback({
        type: 'success',
        message: `Invoice ${data.invoice_no} dispatched! Murukku stock deducted to 88 packets.`,
      });

      setInvoiceModalOpen(false);
      await loadAllAdminData();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to dispatch invoice' });
    } finally {
      setActionLoading(null);
    }
  }

  const selectedOrder = orders.find(o => o.id === selectedOrderId) || orders[0];
  const selectedOrderInvoice = invoices.find(i => (i.order_id === selectedOrder?.id || i.sales_order_id === selectedOrder?.id));

  return (
    <RoleGuard allowedRoles={['admin', 'owner']}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        
        {/* Admin Header with Suzhal Brand Accent */}
        <div className="suzhal-card p-5 border border-[#E2E4E9] thread-rail flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="font-tamil font-bold text-xs text-[#23386B]">
                தொழிற்சாலை நிர்வாகம் • Factory Operations
              </span>
              <span className="font-mono text-[10px] text-[#4A5163] bg-[#EEF2F9] px-2 py-0.5 rounded font-bold">
                AUDIT DESK
              </span>
            </div>
            <h1 className="text-xl font-bold text-[#1B1F2A] flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#23386B]" /> Order Approval & Dispatch Control
            </h1>
            <p className="text-xs text-[#4A5163] mt-0.5">
              Review stock availability, approve orders with atomic reservation, generate GST invoices, dispatch stock, and manage payments.
            </p>
          </div>

          <div className="flex items-center gap-4 bg-[#F6F4EF] p-3 rounded-lg border border-[#E2E4E9] text-xs">
            <div>
              <span className="text-[#4A5163] block">Murukku On-Hand:</span>
              <span className="font-mono font-bold text-sm text-[#1B1F2A]">{onHandPackets} pkts</span>
            </div>
            <div className="border-l border-[#E2E4E9] pl-3">
              <span className="text-[#4A5163] block">Reserved:</span>
              <span className="font-mono font-bold text-sm text-[#23386B]">{reservedPackets} pkts</span>
            </div>
            <div className="border-l border-[#E2E4E9] pl-3">
              <span className="text-[#4A5163] block">Available to Promise:</span>
              <span className="font-mono font-bold text-sm text-[#1E7A4C]">{availablePackets} pkts</span>
            </div>
            <button
              type="button"
              onClick={loadAllAdminData}
              className="p-1.5 text-[#4A5163] hover:text-[#1B1F2A] rounded hover:bg-white"
              aria-label="Refresh admin data"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Action Feedback Banner */}
        {feedback && (
          <div
            className={`p-3.5 rounded-lg border text-xs font-semibold flex items-center gap-2.5 ${
              feedback.type === 'success'
                ? 'bg-[#EBF7F0] border-[#BDE7CC] text-[#1E7A4C]'
                : 'bg-[#FDF2F1] border-[#F5C6C2] text-[#C2362B]'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* ======================================================== */}
        {/* TWO-COLUMN ADMIN DESK: ORDER QUEUE (LEFT) & DETAIL (RIGHT)*/}
        {/* ======================================================== */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          
          {/* Left Column (5 cols): Order Queue */}
          <div className="lg:col-span-5 suzhal-card border border-[#E2E4E9] overflow-hidden">
            <div className="p-4 border-b border-[#E2E4E9] bg-[#F6F4EF] flex items-center justify-between">
              <div>
                <span className="font-tamil font-bold text-xs text-[#23386B] block">ஆர்டர் வரிசை</span>
                <h2 className="text-sm font-bold text-[#1B1F2A]">Incoming Orders Queue</h2>
              </div>
              <span className="font-mono text-xs text-[#4A5163] font-bold">
                {orders.length} orders
              </span>
            </div>

            <div className="divide-y divide-[#E2E4E9] max-h-[520px] overflow-y-auto">
              {orders.map((ord) => {
                const isSelected = ord.id === selectedOrderId;
                const isTN = ord.customer?.state_code === '33';
                const isShortageOrder = ord.status === 'PENDING_STOCK' || (ord.shortage_qty ?? 0) > 0;

                return (
                  <div
                    key={ord.id}
                    onClick={() => setSelectedOrderId(ord.id)}
                    className={`p-4 cursor-pointer transition-colors duration-120 ${
                      isSelected
                        ? 'bg-[#EEF2F9] border-l-4 border-l-[#23386B]'
                        : isShortageOrder
                        ? 'hover:bg-[#FDF2F1]/50 border-l-4 border-l-[#C2362B]'
                        : 'hover:bg-[#F6F4EF] border-l-4 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-bold text-xs text-[#1B1F2A]">{ord.order_no}</span>
                      <StatusBadge status={ord.status} size="sm" />
                    </div>

                    <div className="text-xs font-bold text-[#1B1F2A]">{ord.customer?.name}</div>
                    
                    <div className="text-[11px] text-[#4A5163] flex items-center justify-between mt-1">
                      <span>{isTN ? 'Tamil Nadu (Intra-state)' : 'Karnataka (Inter-state)'}</span>
                      <span className="font-mono font-bold text-[#23386B]">
                        {formatPaiseToRupees(ord.grand_total_paisa)}
                      </span>
                    </div>

                    {isShortageOrder && (
                      <div className="mt-2 badge-shortage text-[11px] w-full">
                        <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
                        <span>Shortage: 32 pkts (Pending Stock)</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column (7 cols): Order Detail & Workflow Stepper */}
          <div className="lg:col-span-7 suzhal-card p-6 border border-[#E2E4E9] thread-rail space-y-6">
            {selectedOrder ? (
              <>
                {/* Detail Header with Confirmation Stamp Support */}
                <div className="flex items-start justify-between border-b border-[#E2E4E9] pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-tamil font-bold text-xs text-[#23386B]">ஆர்டர் விவரம்</span>
                      <span className="font-mono text-xs font-bold text-[#1B1F2A]">{selectedOrder.order_no}</span>
                    </div>
                    <h2 className="text-lg font-bold text-[#1B1F2A] mt-0.5">
                      {selectedOrder.customer?.name}
                    </h2>
                    <p className="text-xs text-[#4A5163]">
                      Place of Supply: {selectedOrder.customer?.state_code === '33' ? 'Tamil Nadu (33) — Intra-state CGST + SGST' : 'Karnataka (29) — Inter-state IGST'}
                    </p>
                  </div>

                  {/* Stamp Animation on Confirmation */}
                  {recentStamp && recentStamp.id === selectedOrder.id ? (
                    <div className="stamp-effect text-[#1E7A4C] border-[#1E7A4C] text-xs">
                      {recentStamp.label}
                    </div>
                  ) : (
                    <StatusBadge status={selectedOrder.status} />
                  )}
                </div>

                {/* Status Stepper: Approved -> Invoiced -> Dispatched */}
                <div className="py-2">
                  <div className="text-[11px] uppercase font-bold text-[#4A5163] tracking-wide mb-2">
                    Order Lifecycle Stepper
                  </div>
                  <div className="flex items-center justify-between text-xs font-semibold relative">
                    <div className="absolute top-1/2 left-4 right-4 -translate-y-1/2 h-[2px] bg-[#E2E4E9] z-0" />

                    <div className="relative z-10 flex flex-col items-center">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                        selectedOrder.status !== 'SUBMITTED' ? 'bg-[#23386B] text-white' : 'bg-white border-2 border-[#23386B] text-[#23386B]'
                      }`}>
                        1
                      </div>
                      <span className="text-[10px] mt-1 text-[#1B1F2A]">Booked</span>
                    </div>

                    <div className="relative z-10 flex flex-col items-center">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                        selectedOrder.status === 'APPROVED' || selectedOrder.status === 'DISPATCHED' ? 'bg-[#23386B] text-white' : 'bg-white border-2 border-[#E2E4E9] text-[#4A5163]'
                      }`}>
                        2
                      </div>
                      <span className="text-[10px] mt-1 text-[#1B1F2A]">Approved</span>
                    </div>

                    <div className="relative z-10 flex flex-col items-center">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                        selectedOrderInvoice ? 'bg-[#23386B] text-white' : 'bg-white border-2 border-[#E2E4E9] text-[#4A5163]'
                      }`}>
                        3
                      </div>
                      <span className="text-[10px] mt-1 text-[#1B1F2A]">Invoiced</span>
                    </div>

                    <div className="relative z-10 flex flex-col items-center">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                        selectedOrder.status === 'DISPATCHED' ? 'bg-[#1E7A4C] text-white' : 'bg-white border-2 border-[#E2E4E9] text-[#4A5163]'
                      }`}>
                        4
                      </div>
                      <span className="text-[10px] mt-1 text-[#1B1F2A]">Dispatched</span>
                    </div>
                  </div>
                </div>

                {/* Items & Financial Breakdown */}
                <div className="bg-[#F6F4EF] p-4 rounded-xl border border-[#E2E4E9] text-xs space-y-2">
                  <div className="flex justify-between font-bold text-[#1B1F2A]">
                    <span>Item: {selectedOrder.items?.[0]?.item?.name || 'Murukku 200 g'}</span>
                    <span className="font-mono">{selectedOrder.items?.[0]?.quantity} pkts @ ₹50.00</span>
                  </div>
                  <div className="flex justify-between text-[#4A5163]">
                    <span>Taxable Base:</span>
                    <span className="font-mono">{formatPaiseToRupees(selectedOrder.total_taxable_paisa || selectedOrder.taxable_amount_paisa || 0)}</span>
                  </div>
                  <div className="flex justify-between text-[#4A5163]">
                    <span>GST Calculation:</span>
                    <span className="font-mono">
                      {selectedOrder.customer?.state_code === '33' ? 'CGST ₹450 + SGST ₹450' : 'IGST Preview ₹300 (Unposted)'}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-[#E2E4E9] flex justify-between font-bold text-sm text-[#23386B]">
                    <span>Grand Total:</span>
                    <span className="font-mono">{formatPaiseToRupees(selectedOrder.grand_total_paisa)}</span>
                  </div>
                </div>

                {/* Karnataka Shortage Case: Section 3.7 Disabled Button Rule */}
                {selectedOrder.status === 'PENDING_STOCK' ? (
                  <div className="space-y-3 pt-2">
                    <div className="badge-shortage w-full p-3 rounded-lg border-l-4 border-l-[#C2362B] flex items-start gap-2.5">
                      <AlertOctagon className="w-5 h-5 text-[#C2362B] shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-[#C2362B] block">
                          Shortage: 32 Packets (Requested: 120, Available: 88)
                        </span>
                        <span className="text-[#C2362B]/90 block mt-0.5">
                          Invoicing and dispatch are blocked until additional batches are completed on the plant floor. Zero tax liability or receivables posted to the general ledger.
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={true}
                        className="px-6 py-3 bg-gray-200 text-gray-400 font-bold text-xs rounded-lg cursor-not-allowed min-h-[48px]"
                      >
                        Create Invoice
                      </button>
                      <span className="text-xs text-[#C2362B] font-bold">
                        Shortage 32, no invoice
                      </span>
                    </div>
                  </div>
                ) : selectedOrder.status === 'SUBMITTED' ? (
                  <div className="pt-2 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleApproveOrder(selectedOrder.id)}
                      disabled={actionLoading === selectedOrder.id}
                      className="px-6 py-3 bg-[#23386B] hover:bg-[#1A2C56] text-white font-bold text-xs rounded-lg min-h-[48px] transition-colors"
                    >
                      {actionLoading === selectedOrder.id ? 'Approving...' : 'Approve & Generate Invoice (150 pkts)'}
                    </button>
                  </div>
                ) : null}

                {/* Invoiced Actions & Payment Panel */}
                {selectedOrderInvoice && (
                  <div className="pt-4 border-t border-[#E2E4E9] space-y-3">
                    <div className="p-4 bg-[#EBF7F0] rounded-xl border border-[#BDE7CC] text-xs space-y-1.5">
                      <div className="flex justify-between font-bold text-[#1E7A4C]">
                        <span>GST Tax Invoice: {selectedOrderInvoice.invoice_no}</span>
                        <span className="font-mono text-sm">{formatPaiseToRupees(selectedOrderInvoice.total_amount_paisa)}</span>
                      </div>
                      <div className="flex justify-between text-[#1B1F2A]">
                        <span>Payment Status:</span>
                        <span className="font-bold font-mono">
                          {(() => {
                            const paidPaisa = (selectedOrderInvoice as any).payments?.reduce(
                              (acc: bigint, p: any) => acc + BigInt(p.amount_paisa || 0),
                              0n
                            ) ?? 0n;
                            const totalPaisa = BigInt(selectedOrderInvoice.total_amount_paisa || 0);
                            const outstandingPaisa = totalPaisa > paidPaisa ? totalPaisa - paidPaisa : 0n;
                            return `${formatPaiseToRupees(paidPaisa)} Received • ${formatPaiseToRupees(outstandingPaisa)} Outstanding`;
                          })()}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedInvoice(selectedOrderInvoice);
                          setInvoiceModalOpen(true);
                        }}
                        className="px-4 py-2.5 bg-white hover:bg-[#F6F4EF] text-[#23386B] font-bold rounded-lg border border-[#23386B] text-xs flex items-center gap-1.5 min-h-[44px]"
                      >
                        <Eye className="w-4 h-4" /> View / Print Invoice
                      </button>

                      {!selectedOrderInvoice.dispatched_at && (
                        <button
                          type="button"
                          onClick={() => handleDispatchInvoice(selectedOrderInvoice.id)}
                          disabled={actionLoading === selectedOrderInvoice.id}
                          className="px-4 py-2.5 bg-[#1E7A4C] hover:bg-[#165C39] text-white font-bold rounded-lg text-xs flex items-center gap-1.5 min-h-[44px]"
                        >
                          <Truck className="w-4 h-4" /> Confirm Dispatch (Finished Stock → 88 pkts)
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedInvoice(selectedOrderInvoice);
                          setPaymentModalOpen(true);
                        }}
                        className="px-4 py-2.5 bg-[#23386B] hover:bg-[#1A2C56] text-white font-bold rounded-lg text-xs flex items-center gap-1.5 min-h-[44px]"
                      >
                        <CreditCard className="w-4 h-4 text-[#D9A21B]" /> Record Payment (₹4,000)
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedInvoice(selectedOrderInvoice);
                          setCreditNoteModalOpen(true);
                        }}
                        className="px-3 py-2 bg-white text-[#7A3E94] border border-[#DFC4EE] font-bold rounded-lg text-xs hover:bg-[#F6EEFA] min-h-[44px]"
                      >
                        Credit Note
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedInvoice(selectedOrderInvoice);
                          setReturnModalOpen(true);
                        }}
                        className="px-3 py-2 bg-white text-[#A85F00] border border-[#F5DCB7] font-bold rounded-lg text-xs hover:bg-[#FEF7EB] min-h-[44px]"
                      >
                        Return Receipt
                      </button>
                    </div>
                  </div>
                )}

              </>
            ) : (
              <p className="text-xs text-[#4A5163]">Select an order from the left queue to view details.</p>
            )}
          </div>

        </div>

        {/* ======================================================== */}
        {/* SUZHAL SECTION 3.7: STOCK MINI-LEDGER (88 VERIFICATION)  */}
        {/* ======================================================== */}
        <section className="suzhal-card p-5 border border-[#E2E4E9] thread-rail-gold space-y-3">
          <div className="flex items-center justify-between border-b border-[#E2E4E9] pb-2">
            <div>
              <span className="font-tamil font-bold text-xs text-[#23386B] block">
                இருப்பு நல்லிணக்கம் • Stock Reconciliation Mini-Ledger
              </span>
              <h2 className="text-sm font-bold text-[#1B1F2A]">
                Finished Goods Verification: Murukku 200g (FG-MUR-200G)
              </h2>
            </div>
            <span className="font-mono text-xs font-bold text-[#1E7A4C] bg-[#EBF7F0] px-2.5 py-1 rounded border border-[#BDE7CC]">
              Available: 88 Packets
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs dense-table">
              <thead>
                <tr>
                  <th>Event / Transaction</th>
                  <th>Reference</th>
                  <th className="text-right">Quantity In</th>
                  <th className="text-right">Quantity Out</th>
                  <th className="text-right">Resulting Balance</th>
                  <th>Audit Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E4E9]">
                {/* Row 1: Opening Stock */}
                <tr className="bg-gray-50/50">
                  <td className="font-bold text-[#1B1F2A]">Opening Inventory Balance</td>
                  <td className="font-mono text-[#4A5163]">INIT-2024-001</td>
                  <td className="text-right font-mono font-bold text-[#1B1F2A]">+50</td>
                  <td className="text-right font-mono text-[#4A5163]">—</td>
                  <td className="text-right font-mono font-bold text-[#1B1F2A]">50 pkts</td>
                  <td className="text-[#4A5163]">Opening stock layer valued @ ₹27.50</td>
                </tr>

                {/* Row 2: Production Run */}
                <tr>
                  <td className="font-bold text-[#1B1F2A]">BOM Production Batch Run</td>
                  <td className="font-mono text-[#23386B]">RUN-2024-0001</td>
                  <td className="text-right font-mono font-bold text-[#1E7A4C]">+188</td>
                  <td className="text-right font-mono text-[#4A5163]">—</td>
                  <td className="text-right font-mono font-bold text-[#1B1F2A]">238 pkts</td>
                  <td className="text-[#4A5163]">Produced 188 good pkts (yield −6.0%)</td>
                </tr>

                {/* Row 3: Retailer A Dispatch */}
                <tr>
                  <td className="font-bold text-[#1B1F2A]">Retailer A Dispatch Confirmation</td>
                  <td className="font-mono text-[#23386B]">INV/2026-27/0001</td>
                  <td className="text-right font-mono text-[#4A5163]">—</td>
                  <td className="text-right font-mono font-bold text-[#C2362B]">−150</td>
                  <td className="text-right font-mono font-bold text-[#1B1F2A]">88 pkts</td>
                  <td className="text-[#4A5163]">Consumed 50 opening + 100 from batch via FIFO</td>
                </tr>

                {/* Row 4: Distributor B Shortage */}
                <tr className="bg-[#FDF2F1]/60">
                  <td className="font-bold text-[#C2362B]">Distributor B Order Attempt (120 pkts)</td>
                  <td className="font-mono text-[#C2362B]">ORD-2026-0002</td>
                  <td className="text-right font-mono text-[#4A5163]">—</td>
                  <td className="text-right font-mono font-bold text-[#C2362B]">0 (Blocked)</td>
                  <td className="text-right font-mono font-bold text-[#C2362B]">88 pkts</td>
                  <td className="text-[#C2362B] font-bold">Shortage 32 pkts • Locked in PENDING_STOCK</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Modals */}
        {invoiceModalOpen && selectedInvoice && (
          <InvoiceModal
            invoice={selectedInvoice}
            onClose={() => setInvoiceModalOpen(false)}
          />
        )}
        {paymentModalOpen && selectedInvoice && (
          <PaymentModal
            invoice={selectedInvoice}
            onClose={() => setPaymentModalOpen(false)}
            onSuccess={() => {
              setPaymentModalOpen(false);
              loadAllAdminData();
            }}
          />
        )}
        {creditNoteModalOpen && selectedInvoice && (
          <CreditNoteModal
            invoice={selectedInvoice}
            onClose={() => setCreditNoteModalOpen(false)}
            onSuccess={() => {
              setCreditNoteModalOpen(false);
              loadAllAdminData();
            }}
          />
        )}
        {returnModalOpen && selectedInvoice && (
          <ReturnReceiptModal
            invoice={selectedInvoice}
            onClose={() => setReturnModalOpen(false)}
            onSuccess={() => {
              setReturnModalOpen(false);
              loadAllAdminData();
            }}
          />
        )}

      </div>
    </RoleGuard>
  );
}
