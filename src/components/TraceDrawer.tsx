'use client';

import React from 'react';
import { X, ArrowDown, FileText, Package, Factory, ShoppingCart, CheckCircle2, AlertOctagon } from 'lucide-react';

export interface TraceChainItem {
  stage: string;
  stageTamil: string;
  ref: string;
  date: string;
  description: string;
  values: { label: string; value: string }[];
  status?: 'success' | 'shortage' | 'info';
}

interface TraceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  figure: string;
  chain: TraceChainItem[];
}

export function TraceDrawer({
  isOpen,
  onClose,
  title,
  figure,
  chain,
}: TraceDrawerProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-[#1B1F2A]/40 flex justify-end">
      {/* Drawer Card */}
      <div className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col border-l border-[#E2E4E9] overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-[#E2E4E9] bg-[#F6F4EF] flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-tamil font-bold text-sm text-[#23386B]">தடமறிதல் வரிசை</span>
              <span className="text-[11px] font-semibold text-[#4A5163] uppercase tracking-wider">
                Auditor Trace Thread
              </span>
            </div>
            <h2 className="text-base font-bold text-[#1B1F2A] mt-0.5">{title}</h2>
            <div className="text-xl font-mono font-bold text-[#23386B] mt-1">
              {figure}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-[#4A5163] hover:text-[#1B1F2A] hover:bg-white rounded-lg border border-[#E2E4E9] transition-colors"
            aria-label="Close trace drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body: Continuous Thread Chain */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="relative pl-6">
            {/* The Continuous Gold Trace Thread Rail */}
            <div className="absolute left-2.5 top-2 bottom-4 w-[2.5px] bg-[#D9A21B] rounded-full" />

            {chain.map((item, index) => {
              const isShortage = item.status === 'shortage';
              const isLast = index === chain.length - 1;

              return (
                <div key={index} className="relative mb-6 last:mb-0">
                  {/* Node Icon on Thread */}
                  <div
                    className={`absolute -left-6 top-1 w-5 h-5 rounded-full flex items-center justify-center border-2 ${
                      isShortage
                        ? 'bg-[#C2362B] border-white text-white'
                        : 'bg-[#23386B] border-[#D9A21B] text-white'
                    }`}
                  >
                    <div className="w-1.5 h-1.5 bg-white rounded-full" />
                  </div>

                  {/* Stage Card */}
                  <div
                    className={`suzhal-card p-3.5 border ${
                      isShortage
                        ? 'border-[#F5C6C2] bg-[#FDF2F1]'
                        : 'border-[#E2E4E9] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-tamil font-bold text-xs text-[#23386B]">
                        {item.stageTamil}
                      </span>
                      <span className="text-[10px] text-[#4A5163] font-mono font-medium">
                        {item.date}
                      </span>
                    </div>

                    <div className="text-xs font-bold text-[#1B1F2A] mt-0.5 flex items-center gap-1.5">
                      <span>{item.stage}</span>
                      <span className="font-mono text-[#D9A21B] bg-[#23386B] text-[10px] px-1.5 py-0.5 rounded">
                        {item.ref}
                      </span>
                    </div>

                    <p className="text-xs text-[#4A5163] mt-1 leading-relaxed">
                      {item.description}
                    </p>

                    {/* Metadata Grid */}
                    <div className="mt-2.5 pt-2 border-t border-[#E2E4E9] grid grid-cols-2 gap-2 text-xs">
                      {item.values.map((v, i) => (
                        <div key={i}>
                          <span className="text-[10px] text-[#4A5163] uppercase block">
                            {v.label}
                          </span>
                          <span className="font-mono font-bold text-[#1B1F2A]">
                            {v.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Note */}
        <div className="p-4 border-t border-[#E2E4E9] bg-[#F6F4EF] text-center">
          <p className="text-[11px] text-[#4A5163]">
            Verified against immutable PostgreSQL inventory cost layers and ledger entries.
          </p>
        </div>
      </div>
    </div>
  );
}
