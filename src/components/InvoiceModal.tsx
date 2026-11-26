'use client';

import React from 'react';
import { SalesInvoice } from '../lib/types';
import { formatPaiseToRupees } from '../lib/currency';
import { Printer, X, FileText, CheckCircle2 } from 'lucide-react';

interface InvoiceModalProps {
  invoice: SalesInvoice | null;
  onClose: () => void;
  onConfirmDispatch?: (invoiceId: string) => void;
  canDispatch?: boolean;
}

export function InvoiceModal({ invoice, onClose, onConfirmDispatch, canDispatch }: InvoiceModalProps) {
  if (!invoice) return null;

  const isTamilNadu = invoice.customer?.state_code === '33';
  const customerStateName = isTamilNadu ? 'Tamil Nadu (33)' : 'Karnataka (29)';

  const handlePrint = () => {
    window.print();
  };

  const totalTaxPaisa = invoice.total_tax_paisa ?? (BigInt(invoice.cgst_amount_paisa || 0) + BigInt(invoice.sgst_amount_paisa || 0) + BigInt(invoice.igst_amount_paisa || 0));

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 print:static print:p-0 print:m-0 print:bg-transparent print:overflow-visible invoice-modal-backdrop">
      <div className="relative bg-white rounded-xl shadow-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto print:shadow-none print:max-w-none print:max-h-none print:m-0 print:p-0 print:border-none print:rounded-none invoice-modal-card">
        
        {/* Header Actions (hidden in print) */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gray-50 print:hidden sticky top-0 z-10">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-amber-600" />
            <h3 className="font-bold text-gray-900">GST Prototype Tax Invoice</h3>
            <span className="text-xs bg-amber-100 text-amber-800 font-semibold px-2 py-0.5 rounded">
              {invoice.invoice_no}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-800 text-white hover:bg-gray-900"
            >
              <Printer className="h-4 w-4" /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-200"
              aria-label="Close invoice preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Invoice Container */}
        <div className="p-8 print:p-0 text-gray-900 text-sm font-sans" id="printable-invoice">
          
          {/* Statutory Prototype Banner */}
          <div className="border border-amber-300 bg-amber-50/50 p-2 print:p-1.5 text-center text-xs print:text-[11px] text-amber-900 font-semibold rounded mb-6 print:mb-3 uppercase tracking-wider">
            Prototype Invoice for Academic & Evaluation Demonstration — Not a Legal Tax Document
          </div>

          {/* Supplier & Invoice Header */}
          <div className="grid grid-cols-2 gap-8 print:gap-4 border-b border-gray-300 pb-6 print:pb-3 mb-6 print:mb-3">
            <div>
              <div className="flex items-baseline gap-2 mb-0.5">
                <span className="text-2xl font-black text-amber-900 tracking-tight font-tamil leading-tight">கைமணம்</span>
                <span className="text-sm font-bold text-gray-800">/ Kaimanam Foods</span>
              </div>
              <div className="text-[11px] text-amber-800 font-tamil font-semibold italic mb-1.5 leading-snug">
                கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!
              </div>
              <div className="text-xs text-gray-600 space-y-0.5">
                <div>Plot 14, Food Processing Zone, Thuvakudi Industrial Area</div>
                <div>Tiruchirappalli, Tamil Nadu – 620015, India</div>
                <div><strong>GSTIN:</strong> 33AABCV1234F1Z0 | <strong>State Code:</strong> 33 (Tamil Nadu)</div>
                <div><strong>Contact:</strong> factory@kaimanam.local | +91 431 2500000</div>
              </div>
            </div>

            <div className="text-right">
              <div className="text-2xl font-black text-gray-900 mb-1">TAX INVOICE</div>
              <div className="text-xs space-y-1">
                <div><strong>Invoice No:</strong> <span className="font-mono">{invoice.invoice_no}</span></div>
                <div><strong>Date of Issue:</strong> {invoice.invoice_date}</div>
                <div><strong>Status:</strong> <span className="font-semibold uppercase">{invoice.status}</span></div>
                {invoice.dispatched_at && (
                  <div className="text-emerald-700">
                    <strong>Dispatched:</strong> {new Date(invoice.dispatched_at).toLocaleDateString()}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Customer / Billed To Section */}
          <div className="grid grid-cols-2 gap-8 print:gap-4 border-b border-gray-300 pb-6 print:pb-3 mb-6 print:mb-3">
            <div>
              <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">
                Billed To (Customer Details)
              </div>
              <div className="text-base font-bold text-gray-900">{invoice.customer?.name}</div>
              <div className="text-xs text-gray-600 mt-1 space-y-0.5">
                <div>{invoice.customer?.address || 'Address on file'}</div>
                <div><strong>State:</strong> {customerStateName}</div>
                <div><strong>GSTIN / UIN:</strong> <span className="font-mono">{invoice.customer?.gstin}</span></div>
                <div><strong>Phone:</strong> {invoice.customer?.phone}</div>
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">
                Tax Determination & Place of Supply
              </div>
              <div className="text-xs text-gray-700 bg-gray-50 p-3 rounded border border-gray-200 space-y-1">
                <div><strong>Place of Supply:</strong> {customerStateName}</div>
                <div>
                  <strong>GST Regime:</strong>{' '}
                  {isTamilNadu ? (
                    <span className="text-indigo-700 font-semibold">Intrastate (CGST 2.5% + SGST 2.5%)</span>
                  ) : (
                    <span className="text-purple-700 font-semibold">Interstate (IGST 5.0%)</span>
                  )}
                </div>
                <div><strong>Reverse Charge:</strong> No</div>
              </div>
            </div>
          </div>

          {/* Line Items Table */}
          <table className="w-full text-left border-collapse mb-6 print:mb-3">
            <thead>
              <tr className="border-b-2 border-gray-800 text-xs font-bold uppercase text-gray-600 bg-gray-50">
                <th className="py-2 px-2">#</th>
                <th className="py-2 px-2">Item Description</th>
                <th className="py-2 px-2">HSN</th>
                <th className="py-2 px-2 text-right">Qty</th>
                <th className="py-2 px-2 text-right">Rate</th>
                <th className="py-2 px-2 text-right">Taxable (₹)</th>
                {isTamilNadu ? (
                  <>
                    <th className="py-2 px-2 text-right">CGST (2.5%)</th>
                    <th className="py-2 px-2 text-right">SGST (2.5%)</th>
                  </>
                ) : (
                  <th className="py-2 px-2 text-right">IGST (5%)</th>
                )}
                <th className="py-2 px-2 text-right">Total (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 text-xs">
              {invoice.items && invoice.items.length > 0 ? (
                invoice.items.map((item, idx) => (
                  <tr key={item.id}>
                    <td className="py-2.5 px-2">{idx + 1}</td>
                    <td className="py-2.5 px-2 font-medium text-gray-900">
                      {item.item?.name || 'Murukku 200 g'}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-gray-500">{item.item?.hsn_code || '1905'}</td>
                    <td className="py-2.5 px-2 text-right font-semibold">
                      {Number(item.quantity).toFixed(0)} {item.unit}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono">
                      {formatPaiseToRupees(item.unit_price_paisa)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono">
                      {formatPaiseToRupees(item.taxable_amount_paisa)}
                    </td>
                    {isTamilNadu ? (
                      <>
                        <td className="py-2.5 px-2 text-right font-mono">
                          {formatPaiseToRupees(item.cgst_amount_paisa)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono">
                          {formatPaiseToRupees(item.sgst_amount_paisa)}
                        </td>
                      </>
                    ) : (
                      <td className="py-2.5 px-2 text-right font-mono">
                        {formatPaiseToRupees(item.igst_amount_paisa)}
                      </td>
                    )}
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-gray-900">
                      {formatPaiseToRupees(item.total_amount_paisa)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={isTamilNadu ? 9 : 8} className="py-4 text-center text-gray-400">
                    No item details available.
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {/* Tax & Total Summary */}
          <div className="flex justify-end mb-8 print:mb-3">
            <div className="w-72 space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-gray-200">
                <span className="text-gray-600">Total Taxable Value:</span>
                <span className="font-mono font-semibold">{formatPaiseToRupees(invoice.taxable_amount_paisa)}</span>
              </div>
              {isTamilNadu ? (
                <>
                  <div className="flex justify-between py-1 border-b border-gray-200">
                    <span className="text-gray-600">CGST (2.5%):</span>
                    <span className="font-mono">{formatPaiseToRupees(invoice.cgst_amount_paisa)}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-gray-200">
                    <span className="text-gray-600">SGST (2.5%):</span>
                    <span className="font-mono">{formatPaiseToRupees(invoice.sgst_amount_paisa)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between py-1 border-b border-gray-200">
                  <span className="text-gray-600">IGST (5.0%):</span>
                  <span className="font-mono">{formatPaiseToRupees(invoice.igst_amount_paisa)}</span>
                </div>
              )}
              <div className="flex justify-between py-1 border-b border-gray-200">
                <span className="text-gray-600">Total Output Tax:</span>
                <span className="font-mono font-semibold">{formatPaiseToRupees(totalTaxPaisa)}</span>
              </div>
              <div className="flex justify-between py-2 border-t-2 border-gray-800 text-base font-extrabold text-amber-900">
                <span>Grand Total (INR):</span>
                <span className="font-mono">{formatPaiseToRupees(invoice.total_amount_paisa)}</span>
              </div>
            </div>
          </div>

          {/* Declaration and Signature */}
          <div className="grid grid-cols-2 gap-8 print:gap-4 border-t border-gray-300 pt-6 print:pt-3 text-xs text-gray-500">
            <div>
              <div className="font-semibold text-gray-700 mb-1">Declaration:</div>
              <p>
                We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.
              </p>
            </div>
            <div className="text-right flex flex-col justify-between items-end h-24 print:h-16">
              <span className="font-bold text-gray-700">For கைமணம் (Kaimanam Foods Pvt Ltd)</span>
              <span className="border-t border-gray-400 pt-1 text-[11px] text-gray-600">
                Authorized Signatory
              </span>
            </div>
          </div>

        </div>

        {/* Footer / Workflow Actions (hidden in print) */}
        <div className="flex items-center justify-between px-6 py-4 bg-gray-50 border-t border-gray-200 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            Close
          </button>
          
          {canDispatch && !invoice.dispatched_at && onConfirmDispatch && (
            <button
              type="button"
              onClick={() => onConfirmDispatch(invoice.id)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 text-white font-semibold rounded-lg hover:bg-emerald-700 shadow-sm"
            >
              <CheckCircle2 className="h-4 w-4" /> Confirm & Post Dispatch (Atomic Stock Reduction)
            </button>
          )}
        </div>

      </div>
    </div>
  );
}
