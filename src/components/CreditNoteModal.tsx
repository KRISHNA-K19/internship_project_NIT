'use client';

import React, { useState } from 'react';
import { SalesInvoice } from '../lib/types';
import { supabase } from '../lib/supabaseClient';
import { formatPaiseToRupees } from '../lib/currency';
import { X, FileDiff, AlertCircle, Info } from 'lucide-react';

interface CreditNoteModalProps {
  invoice: SalesInvoice | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function CreditNoteModal({ invoice, onClose, onSuccess }: CreditNoteModalProps) {
  const [reason, setReason] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!invoice) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoice) return;
    setErrorMsg(null);

    if (!reason.trim()) {
      setErrorMsg('A valid reason is required for issuing a statutory GST Credit Note.');
      return;
    }

    try {
      setLoading(true);
      const { data, error } = await supabase.rpc('rpc_issue_credit_note', {
        p_invoice_id: invoice.id,
        p_reason: reason.trim(),
        p_credit_items: null, // Full invoice credit by default
      });

      if (error) {
        throw error;
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to issue credit note');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl max-w-lg w-full overflow-hidden">
        
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gray-50">
          <div className="flex items-center gap-2">
            <FileDiff className="h-5 w-5 text-purple-600" />
            <h3 className="font-bold text-gray-900">Issue GST Credit Note</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-200"
            aria-label="Close credit note modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="bg-purple-50 border border-purple-200 rounded-lg p-3 text-xs text-purple-900 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <Info className="h-4 w-4 text-purple-700" />
              Auditor Separation Rule
            </div>
            <p>
              Issuing a Credit Note reverses GST liability and customer receivables. 
              <strong> It does NOT restore physical stock</strong> into inventory. 
              Physical stock can only be restored if goods are physically received via a Goods Return Receipt.
            </p>
          </div>

          <div className="bg-gray-50 p-3 rounded-lg border border-gray-200 text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-gray-500">Invoice:</span>
              <span className="font-mono font-bold text-gray-900">{invoice.invoice_no}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Customer:</span>
              <span className="font-medium text-gray-900">{invoice.customer?.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Invoice Total:</span>
              <span className="font-mono font-bold text-gray-900">{formatPaiseToRupees(invoice.total_amount_paisa)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Dispatch Status:</span>
              <span className="font-semibold text-gray-700">
                {invoice.dispatched_at ? 'Dispatched (Delivered)' : 'Pre-Dispatch (In Factory)'}
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="cn-reason" className="block text-xs font-semibold text-gray-700 mb-1">
              Statutory Reason for Credit Note *
            </label>
            <textarea
              id="cn-reason"
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Retailer reported transport packaging damage on receipt; goods written off."
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-purple-500 focus:outline-none"
            />
          </div>

          <div className="pt-4 border-t border-gray-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 bg-purple-700 text-white rounded-lg text-sm font-semibold hover:bg-purple-800 disabled:opacity-50"
            >
              {loading ? 'Issuing...' : 'Issue Credit Note (Reverse Tax & Receivable)'}
            </button>
          </div>
        </form>

      </div>
    </div>
  );
}
