'use client';

import React, { useState } from 'react';
import { SalesInvoice, PaymentMode } from '../lib/types';
import { supabase } from '../lib/supabaseClient';
import { formatPaiseToRupees, rupeesToPaise } from '../lib/currency';
import { X, CreditCard, AlertCircle, QrCode } from 'lucide-react';

interface PaymentModalProps {
  invoice: SalesInvoice | null;
  customerId?: string;
  customerName?: string;
  onClose: () => void;
  onSuccess: () => void;
}

export function PaymentModal({ invoice, customerId, customerName, onClose, onSuccess }: PaymentModalProps) {
  const targetCustomerId = invoice?.customer_id || customerId;
  const targetCustomerName = invoice?.customer?.name || customerName || 'Customer';

  const [amountRupees, setAmountRupees] = useState<string>(
    invoice ? (invoice.total_amount_paisa / 100).toFixed(2) : ''
  );
  const [paymentDate, setPaymentDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('NEFT');
  const [referenceNo, setReferenceNo] = useState<string>('');
  const [bankName, setBankName] = useState<string>('');
  const [chequeNo, setChequeNo] = useState<string>('');
  const [chequeDate, setChequeDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [clearingStatus, setClearingStatus] = useState<string>('CLEARED');
  const [showDemoQR, setShowDemoQR] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!invoice || invoice.status !== 'POSTED') {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 text-center space-y-4">
          <div className="text-rose-600 font-bold text-base">Invalid Payment Target</div>
          <p className="text-xs text-gray-600">
            Customer payments can only be recorded against valid, posted sales invoices. Pending, draft, or uninvoiced orders cannot receive payments.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-gray-900 text-white text-xs font-bold rounded-lg"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!invoice || invoice.status !== 'POSTED') {
      setErrorMsg('A valid POSTED sales invoice is required.');
      return;
    }

    const amountPaisa = rupeesToPaise(amountRupees);
    if (amountPaisa <= BigInt(0)) {
      setErrorMsg('Payment amount must be greater than zero.');
      return;
    }

    // Mode-specific validation
    if (paymentMode === 'NEFT' && !referenceNo.trim()) {
      setErrorMsg('UTR / Bank Reference number is required for NEFT / RTGS payments.');
      return;
    }

    if (paymentMode === 'CHEQUE') {
      if (!chequeNo.trim()) {
        setErrorMsg('Cheque Number is required.');
        return;
      }
      if (!bankName.trim()) {
        setErrorMsg('Bank Name is required.');
        return;
      }
    }

    try {
      setLoading(true);
      const { data, error } = await supabase.rpc('rpc_record_customer_payment', {
        p_customer_id: targetCustomerId,
        p_invoice_id: invoice.id,
        p_payment_date: paymentDate,
        p_amount_paisa: Number(amountPaisa),
        p_payment_mode: paymentMode,
        p_reference_no: referenceNo.trim() || (paymentMode === 'CHEQUE' ? chequeNo.trim() : null),
        p_bank_name: paymentMode === 'CHEQUE' ? bankName.trim() : null,
        p_cheque_no: paymentMode === 'CHEQUE' ? chequeNo.trim() : null,
        p_cheque_date: paymentMode === 'CHEQUE' ? chequeDate : null,
        p_clearing_status: paymentMode === 'CHEQUE' ? clearingStatus : 'CLEARED',
      });

      if (error) {
        throw error;
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to record payment');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl max-w-md w-full overflow-hidden max-h-[90vh] flex flex-col">
        
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gray-50 shrink-0">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-emerald-600" />
            <h3 className="font-bold text-gray-900">Record Customer Payment</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-200"
            aria-label="Close payment modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Customer</label>
            <div className="text-sm font-bold text-gray-900 bg-gray-50 p-2.5 rounded-lg border border-gray-200">
              {targetCustomerName}
            </div>
          </div>

          {invoice && (
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Allocated Invoice</label>
              <div className="text-xs text-gray-700 bg-gray-50 p-2.5 rounded-lg border border-gray-200 flex justify-between">
                <span>{invoice.invoice_no} ({invoice.invoice_date})</span>
                <span className="font-bold font-mono">{formatPaiseToRupees(invoice.total_amount_paisa)}</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pay-amount" className="block text-xs font-semibold text-gray-700 mb-1">
                Amount (₹) *
              </label>
              <input
                id="pay-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                placeholder="7875.00"
              />
            </div>

            <div>
              <label htmlFor="pay-date" className="block text-xs font-semibold text-gray-700 mb-1">
                Payment Date *
              </label>
              <input
                id="pay-date"
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pay-mode" className="block text-xs font-semibold text-gray-700 mb-1">
              Payment Mode *
            </label>
            <select
              id="pay-mode"
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            >
              <option value="NEFT">NEFT / RTGS</option>
              <option value="UPI">UPI</option>
              <option value="CHEQUE">Cheque</option>
              <option value="CASH">Cash</option>
            </select>
          </div>

          {/* Conditional Field: CASH */}
          {paymentMode === 'CASH' && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
              <span className="font-bold block">Cash Payment Receipt</span>
              <p>
                No UTR or bank reference required for physical cash settlement. An authentic internal cash receipt voucher will be automatically generated upon recording.
              </p>
            </div>
          )}

          {/* Conditional Field: UPI */}
          {paymentMode === 'UPI' && (
            <div className="space-y-3">
              <div>
                <label htmlFor="pay-upi-ref" className="block text-xs font-semibold text-gray-700 mb-1">
                  UPI Ref / Transaction ID (Optional)
                </label>
                <input
                  id="pay-upi-ref"
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="e.g. 409823145678 (or leave blank for auto-ref)"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-950">Digital UPI QR Code</span>
                  <button
                    type="button"
                    onClick={() => setShowDemoQR(!showDemoQR)}
                    className="text-[11px] font-bold text-amber-800 underline hover:text-amber-950"
                  >
                    {showDemoQR ? 'Hide Demo QR' : 'Show Demo QR'}
                  </button>
                </div>
                {showDemoQR && (
                  <div className="mt-3 p-3.5 bg-white rounded-xl border border-stone-200 flex flex-col items-center gap-2 text-center shadow-sm">
                    {/* Decorative placeholder - strictly not scannable */}
                    <div className="w-32 h-32 border-2 border-dashed border-stone-300 rounded-xl flex flex-col items-center justify-center bg-stone-50 p-2 text-stone-500">
                      <QrCode className="h-8 w-8 text-stone-400 mb-1" />
                      <span className="text-[10px] font-bold text-stone-700">Demo QR — not scannable.</span>
                      <span className="text-[9px] text-stone-400 mt-0.5">(Decorative placeholder)</span>
                    </div>
                    <span className="text-[11px] text-stone-600 font-medium">
                      Decorative placeholder only. No fake scannable payment QR is generated.
                    </span>
                    <span className="text-[10px] text-amber-900 font-semibold">
                      Missing or unconfigured QR does not block recording payment.
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Conditional Field: NEFT */}
          {paymentMode === 'NEFT' && (
            <div>
              <label htmlFor="pay-ref" className="block text-xs font-semibold text-gray-700 mb-1">
                UTR / Bank Reference No *
              </label>
              <input
                id="pay-ref"
                type="text"
                required
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="e.g. UTR-2026-001"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>
          )}

          {/* Conditional Field: CHEQUE */}
          {paymentMode === 'CHEQUE' && (
            <div className="space-y-3 bg-gray-50 p-3 rounded-lg border border-gray-200">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pay-cheque-no" className="block text-xs font-semibold text-gray-700 mb-1">
                    Cheque Number *
                  </label>
                  <input
                    id="pay-cheque-no"
                    type="text"
                    required
                    value={chequeNo}
                    onChange={(e) => setChequeNo(e.target.value)}
                    placeholder="e.g. 000412"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none bg-white"
                  />
                </div>

                <div>
                  <label htmlFor="pay-bank-name" className="block text-xs font-semibold text-gray-700 mb-1">
                    Bank Name *
                  </label>
                  <input
                    id="pay-bank-name"
                    type="text"
                    required
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g. State Bank of India"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pay-cheque-date" className="block text-xs font-semibold text-gray-700 mb-1">
                    Cheque Date
                  </label>
                  <input
                    id="pay-cheque-date"
                    type="date"
                    value={chequeDate}
                    onChange={(e) => setChequeDate(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none bg-white"
                  />
                </div>

                <div>
                  <label htmlFor="pay-clearing-status" className="block text-xs font-semibold text-gray-700 mb-1">
                    Clearing Status
                  </label>
                  <select
                    id="pay-clearing-status"
                    value={clearingStatus}
                    onChange={(e) => setClearingStatus(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none bg-white"
                  >
                    <option value="CLEARED">CLEARED</option>
                    <option value="PENDING">PENDING</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-gray-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2.5 border border-[#E2E4E9] rounded-lg text-sm font-semibold text-[#4A5163] hover:bg-[#F6F4EF] min-h-[44px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-6 py-2.5 bg-[#23386B] hover:bg-[#1A2C56] text-white rounded-lg text-sm font-bold disabled:opacity-50 min-h-[44px] transition-colors"
            >
              {loading ? 'Recording...' : 'Record Payment (₹4,000)'}
            </button>
          </div>
        </form>

      </div>
    </div>
  );
}
