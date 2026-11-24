'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { getCurrentUserProfile } from '../lib/supabaseClient';
import { UserProfile } from '../lib/types';
import { 
  ShoppingBag, 
  ShieldCheck, 
  Factory, 
  FileSpreadsheet, 
  TrendingUp, 
  ArrowRight, 
  CheckCircle2, 
  Lock, 
  Smartphone, 
  Database 
} from 'lucide-react';

export default function HomePage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);

  useEffect(() => {
    getCurrentUserProfile().then(setProfile);
  }, []);

  const portals = [
    {
      title: 'Salesman Mobile Portal',
      desc: 'Mobile-first field order entry with instant customer search, offline caching in localStorage, and idempotency key duplicate protection.',
      role: 'Salesman',
      href: '/salesman',
      icon: ShoppingBag,
      color: 'bg-amber-500',
    },
    {
      title: 'Factory Admin Control Center',
      desc: 'Order review with real-time stock shortage evaluation, atomic approval, printable GST invoices, dispatch, and traceable credit notes.',
      role: 'Factory Admin',
      href: '/admin',
      icon: ShieldCheck,
      color: 'bg-emerald-600',
    },
    {
      title: 'Production Floor & Inward Intake',
      desc: 'Vendor purchase entry (Flour 60 kg) and BOM-guided batch execution for Murukku 200g with live variance alerts and exact FIFO batch costing.',
      role: 'Supervisor',
      href: '/production',
      icon: Factory,
      color: 'bg-orange-600',
    },
    {
      title: 'Auditor & Accounting Registers',
      desc: 'Read-only GSTR-1 outward tax summary, inward purchase register, source-linked stock ledger, and customer receivables ageing schedule with CSV export.',
      role: 'Accountant',
      href: '/accountant',
      icon: FileSpreadsheet,
      color: 'bg-blue-600',
    },
    {
      title: 'Managing Director Overview',
      desc: 'Executive summary covering available inventory, low-stock safety alerts, yield variance alerts, display cost per packet (₹30.90), and cash flow.',
      role: 'Owner',
      href: '/owner',
      icon: TrendingUp,
      color: 'bg-purple-600',
    },
  ];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10">
      
      {/* Hero Section */}
      <div className="bg-gradient-to-br from-amber-900 via-amber-800 to-amber-950 text-white rounded-3xl p-8 sm:p-12 shadow-xl relative overflow-hidden">
        <div className="max-w-2xl relative z-10 space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/30 text-amber-200 text-xs font-semibold uppercase tracking-wider">
            CDI NIT Tiruchirappalli Internship Prototype
          </div>
          <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-tight">
            Order-to-Audit Manufacturing System
          </h1>
          <p className="text-amber-100/90 text-sm sm:text-base leading-relaxed">
            A production-ready ERP prototype for a small South Indian packaged food manufacturer. 
            Engineered with strict PostgreSQL Row Level Security, exact integer paise arithmetic, atomic transactions, and immutable audit ledgers.
          </p>

          <div className="pt-2 flex flex-wrap gap-3">
            {profile ? (
              <Link
                href={`/${profile.role === 'accountant' ? 'accountant' : profile.role}`}
                className="inline-flex items-center gap-2 px-6 py-3 bg-amber-500 hover:bg-amber-400 text-gray-900 font-bold rounded-xl shadow-md transition-all text-sm min-h-[44px]"
              >
                Open My Workspace ({profile.role}) <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-2 px-6 py-3 bg-amber-500 hover:bg-amber-400 text-gray-900 font-bold rounded-xl shadow-md transition-all text-sm min-h-[44px]"
              >
                Sign In to Workspaces <ArrowRight className="h-4 w-4" />
              </Link>
            )}
            <Link
              href="/accountant"
              className="inline-flex items-center gap-2 px-6 py-3 bg-white/10 hover:bg-white/20 text-white font-semibold rounded-xl border border-white/20 transition-all text-sm min-h-[44px]"
            >
              Auditor View
            </Link>
          </div>
        </div>
      </div>

      {/* Role Workspaces Grid */}
      <div>
        <div className="mb-6">
          <h2 className="text-2xl font-black text-gray-900 tracking-tight">Role-Based Workspaces</h2>
          <p className="text-xs text-gray-600 mt-1">
            Access controls and permissions are enforced at both application layer and PostgreSQL RLS.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {portals.map((p) => {
            const Icon = p.icon;
            return (
              <Link
                key={p.href}
                href={p.href}
                className="bg-white rounded-2xl p-6 border border-gray-200 hover:border-amber-400 hover:shadow-lg transition-all flex flex-col justify-between group"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div className={`h-12 w-12 rounded-xl ${p.color} text-white flex items-center justify-center shadow-sm`}>
                      <Icon className="h-6 w-6" />
                    </div>
                    <span className="text-xs font-bold text-gray-400 uppercase tracking-wider group-hover:text-amber-700">
                      {p.role}
                    </span>
                  </div>

                  <h3 className="text-lg font-bold text-gray-900 mb-2 group-hover:text-amber-900 transition-colors">
                    {p.title}
                  </h3>
                  <p className="text-xs text-gray-600 leading-relaxed">
                    {p.desc}
                  </p>
                </div>

                <div className="mt-6 pt-4 border-t border-gray-100 flex items-center justify-between text-xs font-bold text-amber-700 group-hover:text-amber-800">
                  <span>Enter Workspace</span>
                  <ArrowRight className="h-4 w-4 transform group-hover:translate-x-1 transition-transform" />
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Benchmark Specifications and Technical Guarantees */}
      <section className="bg-white rounded-2xl p-6 sm:p-8 border border-gray-200 shadow-sm space-y-4">
        <h2 className="text-lg font-bold text-gray-900">Benchmark Specifications Verified</h2>
        
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 space-y-1">
            <span className="font-bold text-gray-900 block flex items-center gap-1.5">
              <Database className="h-4 w-4 text-amber-600" /> Exact Integer Arithmetic
            </span>
            <p className="text-gray-600 leading-relaxed">
              All currency stored and calculated in integer paise (`BIGINT`). Zero roundoff errors or floating point drift across FIFO cost layers.
            </p>
          </div>

          <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 space-y-1">
            <span className="font-bold text-gray-900 block flex items-center gap-1.5">
              <Lock className="h-4 w-4 text-emerald-600" /> Atomic Transaction Engine
            </span>
            <p className="text-gray-600 leading-relaxed">
              Order approval, inventory allocation, invoice generation, dispatch, and physical returns execute via atomic PostgreSQL RPCs.
            </p>
          </div>

          <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 space-y-1">
            <span className="font-bold text-gray-900 block flex items-center gap-1.5">
              <Smartphone className="h-4 w-4 text-blue-600" /> Offline Sync & Idempotency
            </span>
            <p className="text-gray-600 leading-relaxed">
              Field orders persist offline in local storage and sync safely with idempotent UUID keys, preventing duplicate orders during network drops.
            </p>
          </div>
        </div>
      </section>

    </main>
  );
}
