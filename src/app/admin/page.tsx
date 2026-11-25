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
  Package 
} from 'lucide-react';

export default function AdminPage() {
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [stockSummary, setStockSummary] = useState<StockSummaryRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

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

    // 1. Load Orders with detail items and customer
    const { data: ordData, error: ordErr } = await supabase
      .from('sales_orders')
      .select(`
        *,
        customer:customers(*),
        salesman:user_profiles!salesman_id(*),
        items:sales_order_items(*, item:items(*))
      `)
      .order('created_at', { ascending: true });

    if (ordData) setOrders(ordData as SalesOrder[]);

    // 2. Load Invoices with items and customer
    const { data: invData, error: invErr } = await supabase
      .from('sales_invoices')
      .select(`
        *,
        customer:customers(*),
        items:sales_invoice_items(*, item:items(*))
      `)
      .order('created_at', { ascending: false });

    if (invData) setInvoices(invData as SalesInvoice[]);

    // 3. Load Stock Summary
    const { data: stockData } = await supabase
      .from('view_stock_summary')
      .select('*')
      .order('item_code');

    if (stockData) setStockSummary(stockData as StockSummaryRow[]);

    setLoading(false);
  }

  // Get Finished Goods Murukku available stock
  const murukkuStock = stockSummary.find(s => s.item_code === 'FG-MURUKKU-200G');
  const availablePackets = murukkuStock ? Number(murukkuStock.available_qty) : 0;
  const onHandPackets = murukkuStock ? Number(murukkuStock.on_hand_qty) : 0;
  const reservedPackets = murukkuStock ? Number(murukkuStock.reserved_qty) : 0;

  async function handleApproveOrder(orderId: string) {
    try {
      setActionLoading(orderId);
      setFeedback(null);

      const { data, error } = await supabase.rpc('rpc_approve_and_invoice_sales_order', {
        p_order_id: orderId,
      });

      if (error) {
        throw error;
      }

      if (data.status === 'PENDING_STOCK') {
        const shortage = data.shortage_qty ?? data.shortage_quantity ?? 0;
        setFeedback({
          type: 'error',
          message: `Stock Shortage! Order marked as PENDING_STOCK. Shortage: ${shortage} pkts. Zero stock reserved.`,
        });
      } else {
        setFeedback({
          type: 'success',
          message: `Order approved and GST Tax Invoice ${data.invoice_no} generated! Total: ${formatPaiseToRupees(data.total_amount_paisa)}.`,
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

      if (error) {
        throw error;
      }

      setFeedback({
        type: 'success',
        message: `Invoice ${data.invoice_no} dispatched! ${data.message || 'On-hand inventory reduced and reservation released.'}`,
      });

      setInvoiceModalOpen(false);
      await loadAllAdminData();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to dispatch invoice' });
    } finally {
      setActionLoading(null);
    }
  }

  return (
    <RoleGuard allowedRoles={['admin', 'owner']}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        
        {/* Admin Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                Factory Operations Desk
              </span>
            </div>
            <h1 className="text-2xl font-black text-gray-900 tracking-tight flex items-center gap-2 mt-1">
              <ShieldCheck className="h-7 w-7 text-amber-600" /> Factory Admin Control Center
            </h1>
            <p className="text-xs text-gray-600 mt-1">
              Order approvals, atomic stock reservation, GST invoice posting, dispatching, collections, and credit notes.
            </p>
          </div>

          {/* Quick Inventory Availability Pulse */}
          <div className="flex items-center gap-4 bg-gray-50 p-3 rounded-lg border border-gray-200 text-xs">
            <div>
              <span className="text-gray-500 block">Murukku 200g On-Hand:</span>
              <span className="font-mono font-bold text-base text-gray-900">{onHandPackets} pkts</span>
            </div>
            <div className="border-l border-gray-300 pl-4">
              <span className="text-gray-500 block">Reserved:</span>
              <span className="font-mono font-bold text-base text-indigo-700">{reservedPackets} pkts</span>
            </div>
            <div className="border-l border-gray-300 pl-4">
              <span className="text-gray-500 block">Available to Promise:</span>
              <span className="font-mono font-bold text-base text-emerald-700">{availablePackets} pkts</span>
            </div>
            <button
              type="button"
              onClick={loadAllAdminData}
              className="p-2 text-gray-500 hover:text-gray-800 rounded-lg hover:bg-gray-200 min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Refresh admin data"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Action Feedback Banner */}
        {feedback && (
          <div
            className={`p-4 rounded-xl border flex items-center gap-3 text-sm ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
            role="status"
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0" />
            )}
            <span className="font-medium">{feedback.message}</span>
          </div>
        )}

        {/* 1. Incoming Orders Table */}
        <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden" aria-labelledby="incoming-orders-heading">
          <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
            <div>
              <h2 id="incoming-orders-heading" className="font-bold text-gray-900 text-lg flex items-center gap-2">
                <FileCheck2 className="h-5 w-5 text-amber-700" /> Incoming Sales Orders
              </h2>
              <p className="text-xs text-gray-500">
                Review available stock vs ordered quantity. Approvals reserve stock atomically.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50/80 border-b border-gray-200 text-gray-600 font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Order No</th>
                  <th className="py-3 px-4">Customer & State</th>
                  <th className="py-3 px-4">Salesman</th>
                  <th className="py-3 px-4">Ordered Quantity</th>
                  <th className="py-3 px-4">Stock Status</th>
                  <th className="py-3 px-4 text-right">Order Value (₹)</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-gray-400">
                      No incoming orders. Orders booked by salesmen will appear here.
                    </td>
                  </tr>
                ) : (
                  orders.map((ord) => {
                    const item = ord.items?.[0];
                    const orderedQty = item ? Number(item.quantity) : 0;
                    const hasSufficientStock = availablePackets >= orderedQty;
                    const isSubmitted = ord.status === 'SUBMITTED';
                    const isPendingStock = ord.status === 'PENDING_STOCK';

                    return (
                      <tr key={ord.id} className="hover:bg-gray-50">
                        <td className="py-3.5 px-4 font-mono font-bold text-gray-900">{ord.order_no}</td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-gray-900">{ord.customer?.name}</div>
                          <div className="text-[11px] text-gray-500">
                            {ord.customer?.state_code === '33' ? 'Tamil Nadu (Intrastate)' : 'Karnataka (Interstate)'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-gray-700">{ord.salesman?.full_name || 'Salesman'}</td>
                        <td className="py-3.5 px-4 font-semibold text-gray-900">
                          {orderedQty} {item?.unit || 'PACKET'}
                        </td>
                        <td className="py-3.5 px-4">
                          {isSubmitted && (
                            hasSufficientStock ? (
                              <span className="text-emerald-700 font-semibold flex items-center gap-1">
                                <CheckCircle2 className="h-3.5 w-3.5" /> In Stock ({availablePackets} avail)
                              </span>
                            ) : (
                              <span className="text-rose-700 font-semibold flex items-center gap-1">
                                <AlertTriangle className="h-3.5 w-3.5" /> Shortage of {orderedQty - availablePackets} pkts
                              </span>
                            )
                          )}
                          {isPendingStock && (
                            <span className="text-amber-800 font-bold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                              Shortage: {Number(ord.shortage_qty ?? ord.shortage_quantity ?? 0).toFixed(0)} pkts
                            </span>
                          )}
                          {ord.status === 'APPROVED' && (
                            <span className="text-indigo-700 font-semibold">Stock Reserved ({orderedQty} pkts)</span>
                          )}
                          {ord.status === 'DISPATCHED' && (
                            <span className="text-gray-500">Dispatched from stock</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-gray-900">
                          {formatPaiseToRupees(ord.grand_total_paisa)}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusBadge status={ord.status} size="sm" />
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {isSubmitted && (
                            <button
                              type="button"
                              onClick={() => handleApproveOrder(ord.id)}
                              disabled={actionLoading === ord.id}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold text-white shadow-sm transition-all min-h-[38px] ${
                                hasSufficientStock
                                  ? 'bg-amber-600 hover:bg-amber-700'
                                  : 'bg-amber-800 hover:bg-amber-900'
                              } disabled:opacity-50`}
                            >
                              {actionLoading === ord.id
                                ? 'Processing...'
                                : hasSufficientStock
                                ? 'Approve & Invoice'
                                : 'Evaluate Shortage'}
                            </button>
                          )}
                          {isPendingStock && (
                            hasSufficientStock ? (
                              <button
                                type="button"
                                onClick={() => handleApproveOrder(ord.id)}
                                disabled={actionLoading === ord.id}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold text-white shadow-sm bg-amber-600 hover:bg-amber-700 transition-all min-h-[38px] disabled:opacity-50"
                              >
                                {actionLoading === ord.id ? 'Processing...' : 'Approve & Invoice'}
                              </button>
                            ) : (
                              <span className="text-xs text-amber-800 font-bold bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-lg inline-block">
                                Awaiting Stock ({Number(ord.shortage_qty ?? 0).toFixed(0)} pkts)
                              </span>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* 2. Posted Invoices & Billing Operations Table */}
        <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden" aria-labelledby="invoices-heading">
          <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
            <div>
              <h2 id="invoices-heading" className="font-bold text-gray-900 text-lg flex items-center gap-2">
                <Truck className="h-5 w-5 text-emerald-700" /> Posted GST Invoices & Dispatch Control
              </h2>
              <p className="text-xs text-gray-500">
                View printable GST invoices, confirm dispatches, record payments, and issue credit notes.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50/80 border-b border-gray-200 text-gray-600 font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Invoice No</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Taxable (₹)</th>
                  <th className="py-3 px-4 text-right">GST (₹)</th>
                  <th className="py-3 px-4 text-right">Total (₹)</th>
                  <th className="py-3 px-4">Dispatch Status</th>
                  <th className="py-3 px-4">Invoice Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-gray-400">
                      No invoices posted yet. Approved orders automatically generate GST invoices here.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-gray-50">
                      <td className="py-3.5 px-4 font-mono font-bold text-gray-900">{inv.invoice_no}</td>
                      <td className="py-3.5 px-4 font-semibold text-gray-900">{inv.customer?.name}</td>
                      <td className="py-3.5 px-4 text-gray-600">{inv.invoice_date}</td>
                      <td className="py-3.5 px-4 text-right font-mono">{formatPaiseToRupees(inv.taxable_amount_paisa)}</td>
                      <td className="py-3.5 px-4 text-right font-mono text-gray-700">
                        {formatPaiseToRupees(BigInt(inv.cgst_amount_paisa || 0) + BigInt(inv.sgst_amount_paisa || 0) + BigInt(inv.igst_amount_paisa || 0))}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-gray-900">{formatPaiseToRupees(inv.total_amount_paisa)}</td>
                      <td className="py-3.5 px-4">
                        {inv.dispatched_at ? (
                          <span className="text-emerald-700 font-bold flex items-center gap-1">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Dispatched
                          </span>
                        ) : (
                          <span className="text-amber-800 font-bold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                            Awaiting Dispatch
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge status={inv.status} size="sm" />
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {/* View / Print Invoice */}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedInvoice(inv);
                              setInvoiceModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-md font-semibold text-xs min-h-[36px]"
                            title="View / Print GST Invoice"
                          >
                            <Eye className="h-3.5 w-3.5" /> View / Print
                          </button>

                          {/* Confirm Dispatch Button */}
                          {!inv.dispatched_at && inv.status === 'POSTED' && (
                            <button
                              type="button"
                              onClick={() => handleDispatchInvoice(inv.id)}
                              disabled={actionLoading === inv.id}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md font-semibold text-xs min-h-[36px] disabled:opacity-50"
                            >
                              <Truck className="h-3.5 w-3.5" /> Confirm Dispatch
                            </button>
                          )}

                          {/* Record Payment Button */}
                          {inv.status !== 'CANCELLED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedInvoice(inv);
                                setPaymentModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-semibold text-xs min-h-[36px]"
                              title="Record Payment"
                            >
                              <CreditCard className="h-3.5 w-3.5" /> Payment
                            </button>
                          )}

                          {/* Issue Credit Note Button */}
                          {inv.status === 'POSTED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedInvoice(inv);
                                setCreditNoteModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded-md font-semibold text-xs min-h-[36px]"
                              title="Issue Credit Note"
                            >
                              <FileDiff className="h-3.5 w-3.5" /> Credit Note
                            </button>
                          )}

                          {/* Physical Return Button (if already credited or dispatched) */}
                          {inv.dispatched_at && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedInvoice(inv);
                                setReturnModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-700 hover:bg-amber-800 text-white rounded-md font-semibold text-xs min-h-[36px]"
                              title="Receive Goods Return"
                            >
                              <PackageCheck className="h-3.5 w-3.5" /> Restock Return
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

      </main>

      {/* Modals */}
      {invoiceModalOpen && selectedInvoice && (
        <InvoiceModal
          invoice={selectedInvoice}
          onClose={() => setInvoiceModalOpen(false)}
          onConfirmDispatch={handleDispatchInvoice}
          canDispatch={true}
        />
      )}

      {paymentModalOpen && selectedInvoice && (
        <PaymentModal
          invoice={selectedInvoice}
          onClose={() => setPaymentModalOpen(false)}
          onSuccess={() => {
            setFeedback({ type: 'success', message: 'Payment recorded and posted to customer ledger.' });
            loadAllAdminData();
          }}
        />
      )}

      {creditNoteModalOpen && selectedInvoice && (
        <CreditNoteModal
          invoice={selectedInvoice}
          onClose={() => setCreditNoteModalOpen(false)}
          onSuccess={() => {
            setFeedback({ type: 'success', message: 'Credit Note issued! Tax liability and receivables reversed. Physical stock untouched.' });
            loadAllAdminData();
          }}
        />
      )}

      {returnModalOpen && selectedInvoice && (
        <ReturnReceiptModal
          invoice={selectedInvoice}
          onClose={() => setReturnModalOpen(false)}
          onSuccess={() => {
            setFeedback({ type: 'success', message: 'Physical return receipt processed into stock ledger and inspection log recorded.' });
            loadAllAdminData();
          }}
        />
      )}
    </RoleGuard>
  );
}
