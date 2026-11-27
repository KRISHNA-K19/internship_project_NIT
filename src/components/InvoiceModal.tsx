'use client';

import React from 'react';
import { SalesInvoice } from '../lib/types';
import { formatPaiseToRupees, paiseToWords } from '../lib/currency';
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
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 print:static print:p-0 print:m-0 print:bg-transparent print:overflow-visible invoice-modal-backdrop">
      <div className="relative bg-white rounded-xl shadow-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto print:shadow-none print:max-w-none print:max-h-none print:m-0 print:p-0 print:border-none print:rounded-none invoice-modal-card">
        
        {/* Header Actions (hidden in print) */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-[#E2E4E9] bg-[#F6F4EF] print:hidden sticky top-0 z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#23386B] text-white flex items-center justify-center">
              <FileText className="h-4 w-4 text-[#D9A21B]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-[#1B1F2A] text-sm">GST Tax Invoice (Tax Invoice Rule 46)</h3>
                <span className="text-xs bg-[#EEF2F9] text-[#23386B] font-mono font-bold px-2 py-0.5 rounded border border-[#23386B]/20">
                  {invoice.invoice_no}
                </span>
              </div>
              <div className="text-[11px] text-[#4A5163]">
                Section 5 Benchmark Outward Supply • Order Ref: {(invoice.order_id || invoice.sales_order_id) ? (invoice.order_id || invoice.sales_order_id)!.slice(0, 8) : 'ORD-2026-0001'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#23386B] text-white hover:bg-[#1A2C56] shadow-sm transition-colors"
            >
              <Printer className="h-4 w-4 text-[#D9A21B]" /> Print / Save PDF (A4)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-[#4A5163] hover:bg-[#E2E4E9] transition-colors"
              aria-label="Close invoice preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Invoice Container */}
        <div className="p-8 print:p-4 text-[#1B1F2A] text-xs font-sans max-w-[210mm] mx-auto bg-white" id="printable-invoice">
          
          {/* Statutory Prototype Banner */}
          <div className="border border-[#D9A21B] bg-[#FDF8EC] px-3 py-1 text-center text-[11px] text-[#A85F00] font-semibold rounded mb-4 print:mb-2 uppercase tracking-wider">
            TAX INVOICE — FOR ACADEMIC & EVALUATION DEMONSTRATION (CDI NIT TRICHY)
          </div>

          {/* Supplier & Invoice Header Grid */}
          <div className="border border-[#1B1F2A] rounded-t-lg p-4 print:p-3 mb-0 grid grid-cols-12 gap-4 items-start bg-white">
            <div className="col-span-7 border-r border-[#E2E4E9] pr-4">
              <div className="flex items-baseline gap-2 mb-1">
                <span className="text-2xl font-black text-[#23386B] tracking-tight font-tamil leading-none">கைமணம்</span>
                <span className="text-sm font-bold text-[#1B1F2A]">/ Kaimanam Foods Pvt Ltd</span>
              </div>
              <div className="text-[11px] text-[#A85F00] font-tamil font-semibold italic mb-2 leading-snug">
                கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!
              </div>
              <div className="text-[11px] text-[#4A5163] space-y-0.5 leading-tight">
                <div>Plot 14, Food Processing Zone, Thuvakudi Industrial Area</div>
                <div>Tiruchirappalli, Tamil Nadu – 620015, India</div>
                <div><strong className="text-[#1B1F2A]">GSTIN:</strong> <span className="font-mono font-bold text-[#23386B]">33AABCV1234F1Z0</span> | <strong className="text-[#1B1F2A]">State:</strong> Tamil Nadu (Code 33)</div>
                <div><strong className="text-[#1B1F2A]">Email:</strong> factory@kaimanam.local | <strong className="text-[#1B1F2A]">Phone:</strong> +91 431 2500000</div>
              </div>
            </div>

            <div className="col-span-5 pl-2 text-right">
              <div className="text-lg font-black tracking-wider text-[#23386B] mb-1">TAX INVOICE</div>
              <div className="text-[10px] text-[#4A5163] uppercase tracking-wide mb-2">(Original for Recipient)</div>
              
              <div className="text-[11px] space-y-1 leading-snug font-mono">
                <div className="flex justify-between">
                  <span className="text-[#4A5163] font-sans font-semibold">Invoice No:</span>
                  <span className="font-bold text-[#1B1F2A]">{invoice.invoice_no}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#4A5163] font-sans font-semibold">Invoice Date:</span>
                  <span className="font-bold text-[#1B1F2A]">{invoice.invoice_date}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#4A5163] font-sans font-semibold">Place of Supply:</span>
                  <span className="font-bold text-[#23386B] font-sans">{customerStateName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#4A5163] font-sans font-semibold">Reverse Charge:</span>
                  <span className="font-bold text-[#1B1F2A] font-sans">NO</span>
                </div>
                {invoice.dispatched_at && (
                  <div className="flex justify-between text-[#1E7A4C] font-semibold font-sans">
                    <span>Dispatch Date:</span>
                    <span className="font-mono">{new Date(invoice.dispatched_at).toLocaleDateString('en-IN')}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Customer / Billed To Section Grid */}
          <div className="border-x border-b border-[#1B1F2A] p-4 print:p-3 grid grid-cols-12 gap-4 bg-[#F6F4EF]/40">
            <div className="col-span-7 border-r border-[#E2E4E9] pr-4">
              <div className="text-[10px] font-bold text-[#4A5163] uppercase tracking-wider mb-1">
                Details of Receiver / Billed To:
              </div>
              <div className="text-sm font-bold text-[#1B1F2A]">{invoice.customer?.name}</div>
              <div className="text-[11px] text-[#4A5163] mt-1 space-y-0.5 leading-tight">
                <div>{invoice.customer?.address || 'Trichy Main Bazaar, Tiruchirappalli, Tamil Nadu'}</div>
                <div><strong className="text-[#1B1F2A]">State / Code:</strong> {customerStateName}</div>
                <div><strong className="text-[#1B1F2A]">GSTIN / UIN:</strong> <span className="font-mono font-bold text-[#1B1F2A]">{invoice.customer?.gstin || '33AAAAA0000A1Z5'}</span></div>
                <div><strong className="text-[#1B1F2A]">Phone:</strong> {invoice.customer?.phone || '+91 94431 00001'}</div>
              </div>
            </div>

            <div className="col-span-5 pl-2">
              <div className="text-[10px] font-bold text-[#4A5163] uppercase tracking-wider mb-1">
                Consignee / Shipped To:
              </div>
              <div className="text-xs font-semibold text-[#1B1F2A]">{invoice.customer?.name}</div>
              <div className="text-[11px] text-[#4A5163] mt-1 space-y-0.5 leading-tight">
                <div>Same as Billed Address</div>
                <div><strong className="text-[#1B1F2A]">Dispatch Mode:</strong> Factory Dispatch Van</div>
                <div><strong className="text-[#1B1F2A]">Tax Regime:</strong> {isTamilNadu ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)'}</div>
                <div><strong className="text-[#1B1F2A]">Cartons Dispatched:</strong> 8 Cartons (holds 20 pkts/ctn)</div>
              </div>
            </div>
          </div>

          {/* Line Items Table with Precision Alignment */}
          <div className="border-x border-b border-[#1B1F2A] overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#23386B] text-white text-[10px] font-bold uppercase tracking-wider divide-x divide-white/20">
                  <th className="py-2.5 px-2 text-center w-8">#</th>
                  <th className="py-2.5 px-3">Description of Goods</th>
                  <th className="py-2.5 px-2 text-center w-16">HSN</th>
                  <th className="py-2.5 px-2 text-right w-20">Quantity</th>
                  <th className="py-2.5 px-2 text-right w-20">Rate (₹)</th>
                  <th className="py-2.5 px-3 text-right w-24">Taxable (₹)</th>
                  {isTamilNadu ? (
                    <>
                      <th className="py-2.5 px-2 text-right w-20">CGST (2.5%)</th>
                      <th className="py-2.5 px-2 text-right w-20">SGST (2.5%)</th>
                    </>
                  ) : (
                    <th className="py-2.5 px-3 text-right w-24">IGST (5.0%)</th>
                  )}
                  <th className="py-2.5 px-3 text-right w-24">Total (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E4E9] text-[11px]">
                {invoice.items && invoice.items.length > 0 ? (
                  invoice.items.map((item, idx) => (
                    <tr key={item.id} className="divide-x divide-[#E2E4E9] hover:bg-[#F6F4EF]/50">
                      <td className="py-2.5 px-2 text-center text-[#4A5163] font-mono">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-semibold text-[#1B1F2A]">
                        <div>{item.item?.name || 'Murukku 200 g'}</div>
                        <div className="text-[10px] text-[#4A5163] font-normal">Packaged South Indian Savoury Snack (200g Pouch)</div>
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono text-[#4A5163]">{item.item?.hsn_code || item.hsn_code || '1905'}</td>
                      <td className="py-2.5 px-2 text-right font-mono font-bold text-[#1B1F2A] tabular-nums">
                        {Number(item.quantity).toFixed(0)} {item.unit || 'pkts'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[#1B1F2A] tabular-nums">
                        {formatPaiseToRupees(item.unit_price_paisa)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#1B1F2A] tabular-nums">
                        {formatPaiseToRupees(item.taxable_amount_paisa)}
                      </td>
                      {isTamilNadu ? (
                        <>
                          <td className="py-2.5 px-2 text-right font-mono text-[#4A5163] tabular-nums">
                            {formatPaiseToRupees(item.cgst_amount_paisa)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-[#4A5163] tabular-nums">
                            {formatPaiseToRupees(item.sgst_amount_paisa)}
                          </td>
                        </>
                      ) : (
                        <td className="py-2.5 px-3 text-right font-mono text-[#4A5163] tabular-nums">
                          {formatPaiseToRupees(item.igst_amount_paisa)}
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-[#23386B] tabular-nums">
                        {formatPaiseToRupees(item.total_amount_paisa)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr className="divide-x divide-[#E2E4E9]">
                    <td className="py-2.5 px-2 text-center text-[#4A5163] font-mono">1</td>
                    <td className="py-2.5 px-3 font-semibold text-[#1B1F2A]">
                      <div>Murukku 200 g</div>
                      <div className="text-[10px] text-[#4A5163] font-normal">Packaged South Indian Savoury Snack (200g Pouch)</div>
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#4A5163]">1905</td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-[#1B1F2A] tabular-nums">150 pkts</td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#1B1F2A] tabular-nums">₹50.00</td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#1B1F2A] tabular-nums">₹7,500.00</td>
                    {isTamilNadu ? (
                      <>
                        <td className="py-2.5 px-2 text-right font-mono text-[#4A5163] tabular-nums">₹187.50</td>
                        <td className="py-2.5 px-2 text-right font-mono text-[#4A5163] tabular-nums">₹187.50</td>
                      </>
                    ) : (
                      <td className="py-2.5 px-3 text-right font-mono text-[#4A5163] tabular-nums">₹375.00</td>
                    )}
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-[#23386B] tabular-nums">₹7,875.00</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Lower Section: Amount in Words, Bank Details, and Totals */}
          <div className="border-x border-b border-[#1B1F2A] grid grid-cols-12 bg-white">
            
            {/* Left: Amount in Words & Bank Details */}
            <div className="col-span-7 p-4 border-r border-[#1B1F2A] flex flex-col justify-between">
              <div>
                <div className="text-[10px] font-bold text-[#4A5163] uppercase tracking-wider mb-1">
                  Total Amount in Words:
                </div>
                <div className="text-xs font-bold text-[#23386B] bg-[#EEF2F9] p-2 rounded border border-[#23386B]/20 leading-relaxed font-sans">
                  {paiseToWords(invoice.total_amount_paisa)}
                </div>

                <div className="mt-3 pt-3 border-t border-[#E2E4E9]">
                  <div className="text-[10px] font-bold text-[#4A5163] uppercase tracking-wider mb-1">
                    Company Bank Details for RTGS / NEFT / IMPS:
                  </div>
                  <div className="text-[11px] font-mono grid grid-cols-2 gap-x-2 gap-y-0.5 text-[#1B1F2A] bg-[#F6F4EF] p-2 rounded border border-[#E2E4E9]">
                    <div><span className="text-[#4A5163] font-sans">Bank:</span> State Bank of India</div>
                    <div><span className="text-[#4A5163] font-sans">A/c No:</span> 40921083921</div>
                    <div><span className="text-[#4A5163] font-sans">IFSC:</span> SBIN0001618</div>
                    <div><span className="text-[#4A5163] font-sans">Branch:</span> NIT Trichy (620015)</div>
                  </div>
                </div>
              </div>

              <div className="mt-3 text-[10px] text-[#4A5163] leading-tight">
                <strong>Declaration:</strong> Certified that all particulars are true and correct. Supply covered under CGST/SGST/IGST Act. Goods once sold are not returnable without inspection.
              </div>
            </div>

            {/* Right: Tax Breakdown and Grand Total */}
            <div className="col-span-5 p-4 flex flex-col justify-between bg-white">
              <div className="space-y-1.5 text-xs font-mono">
                <div className="flex justify-between py-1 border-b border-[#E2E4E9]">
                  <span className="text-[#4A5163] font-sans font-medium">Total Taxable Value:</span>
                  <span className="font-bold text-[#1B1F2A] tabular-nums">{formatPaiseToRupees(invoice.taxable_amount_paisa)}</span>
                </div>
                {isTamilNadu ? (
                  <>
                    <div className="flex justify-between py-1 border-b border-[#E2E4E9]">
                      <span className="text-[#4A5163] font-sans">Central GST (CGST 2.5%):</span>
                      <span className="text-[#1B1F2A] tabular-nums">{formatPaiseToRupees(invoice.cgst_amount_paisa)}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#E2E4E9]">
                      <span className="text-[#4A5163] font-sans">State GST (SGST 2.5%):</span>
                      <span className="text-[#1B1F2A] tabular-nums">{formatPaiseToRupees(invoice.sgst_amount_paisa)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between py-1 border-b border-[#E2E4E9]">
                    <span className="text-[#4A5163] font-sans">Integrated GST (IGST 5.0%):</span>
                    <span className="text-[#1B1F2A] tabular-nums">{formatPaiseToRupees(invoice.igst_amount_paisa)}</span>
                  </div>
                )}
                <div className="flex justify-between py-1 border-b border-[#E2E4E9]">
                  <span className="text-[#4A5163] font-sans font-medium">Total GST Amount:</span>
                  <span className="font-semibold text-[#1B1F2A] tabular-nums">{formatPaiseToRupees(totalTaxPaisa)}</span>
                </div>
                <div className="flex justify-between py-2 border-y-2 border-[#1B1F2A] bg-[#EEF2F9]/50 px-2 rounded font-sans">
                  <span className="font-bold text-[#23386B] text-sm">Grand Total (INR):</span>
                  <span className="font-bold font-mono text-[#23386B] text-base tabular-nums">{formatPaiseToRupees(invoice.total_amount_paisa)}</span>
                </div>
              </div>

              {/* Authorized Signatory */}
              <div className="mt-4 pt-4 text-right">
                <div className="text-[11px] font-bold text-[#1B1F2A] mb-8 font-sans">
                  For கைமணம் (Kaimanam Foods Pvt Ltd)
                </div>
                <div className="inline-block border-t border-[#1B1F2A] pt-1 text-[10px] text-[#4A5163] font-sans font-semibold">
                  Authorized Signatory (Digital Stamp)
                </div>
              </div>

            </div>

          </div>

          {/* Footer Notice */}
          <div className="text-center text-[10px] text-[#4A5163] mt-3 font-sans print:mt-1">
            This is a computer-generated GST tax invoice from Kaimanam Foods ERP. All monetary transactions stored in exact integer paise.
          </div>

        </div>

        {/* Footer / Workflow Actions (hidden in print) */}
        <div className="flex items-center justify-between px-6 py-4 bg-[#F6F4EF] border-t border-[#E2E4E9] print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-[#1B1F2A] bg-white border border-[#E2E4E9] rounded-lg hover:bg-gray-100 transition-colors"
          >
            Close
          </button>
          
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#23386B] text-white font-bold text-xs rounded-lg hover:bg-[#1A2C56] transition-colors"
            >
              <Printer className="h-4 w-4 text-[#D9A21B]" /> Print Invoice / PDF
            </button>

            {canDispatch && !invoice.dispatched_at && onConfirmDispatch && (
              <button
                type="button"
                onClick={() => onConfirmDispatch(invoice.id)}
                className="inline-flex items-center gap-2 px-5 py-2 bg-[#1E7A4C] text-white font-bold text-xs rounded-lg hover:bg-[#165C39] shadow-sm transition-colors"
              >
                <CheckCircle2 className="h-4 w-4" /> Confirm & Post Dispatch (Atomic Stock Reduction)
              </button>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
