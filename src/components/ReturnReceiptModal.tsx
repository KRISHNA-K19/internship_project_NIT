'use client';

import React, { useState } from 'react';
import { SalesInvoice } from '../lib/types';
import { supabase } from '../lib/supabaseClient';
import { X, RotateCcw, AlertCircle, Info, PackageCheck } from 'lucide-react';

interface ReturnReceiptModalProps {
  invoice: SalesInvoice | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function ReturnReceiptModal({ invoice, onClose, onSuccess }: ReturnReceiptModalProps) {
  const [returnQty, setReturnQty] = useState<number>(10);
  const [remarks, setRemarks] = useState<string>('Customer returned goods physically received into factory inventory.');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!invoice) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (returnQty <= 0) {
      setErrorMsg('Return quantity must be greater than zero.');
      return;
    }

    try {
      setLoading(true);
      // Construct item payload from invoice items
      const targetItem = invoice?.items?.[0];
      if (!targetItem) {
        throw new Error('Invoice has no line items.');
      }

      const itemsPayload = [
        {
          item_id: targetItem.item_id,
          quantity: returnQty,
          unit: targetItem.unit,
        }
      ];

      const { data, error } = await supabase.rpc('rpc_receive_sales_return', {
        p_invoice_id: invoice.id,
        p_items: itemsPayload,
        p_remarks: remarks.trim(),
      });

      if (error) {
        throw error;
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to record return receipt');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl max-w-lg w-full overflow-hidden">
        
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gray-50">
          <div className="flex items-center gap-2">
            <PackageCheck className="h-5 w-5 text-emerald-600" />
            <h3 className="font-bold text-gray-900">Record Physical Return Receipt</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-200"
            aria-label="Close return receipt modal"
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

          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-900 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <Info className="h-4 w-4 text-emerald-700" />
              Physical Stock Receipt
            </div>
            <p>
              This action creates an authentic <strong>Goods Return Receipt</strong> voucher. 
              It increases on-hand inventory in the stock ledger and adds a new FIFO cost layer at the allocated dispatch cost.
            </p>
          </div>

          <div className="bg-gray-50 p-3 rounded-lg border border-gray-200 text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-gray-500">Originating Invoice:</span>
              <span className="font-mono font-bold text-gray-900">{invoice.invoice_no}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Customer:</span>
              <span className="font-medium text-gray-900">{invoice.customer?.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Dispatched Quantity:</span>
              <span className="font-semibold text-gray-800">
                {invoice.items?.[0] ? `${Number(invoice.items[0].quantity).toFixed(0)} ${invoice.items[0].unit}` : '150 PACKET'}
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="ret-qty" className="block text-xs font-semibold text-gray-700 mb-1">
              Physically Returned Quantity (Packets) *
            </label>
            <input
              id="ret-qty"
              type="number"
              min="1"
              max={invoice.items?.[0]?.quantity || 150}
              required
              value={returnQty}
              onChange={(e) => setReturnQty(Number(e.target.value))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="ret-remarks" className="block text-xs font-semibold text-gray-700 mb-1">
              Inspector Notes / Condition *
            </label>
            <textarea
              id="ret-remarks"
              rows={2}
              required
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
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
              className="px-5 py-2 bg-emerald-700 text-white rounded-lg text-sm font-semibold hover:bg-emerald-800 disabled:opacity-50"
            >
              {loading ? 'Receiving...' : 'Receive Return into Stock (Create FIFO Layer)'}
            </button>
          </div>
        </form>

      </div>
    </div>
  );
}
