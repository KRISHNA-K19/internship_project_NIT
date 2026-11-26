'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase, getCurrentUserProfile } from '../lib/supabaseClient';
import { UserProfile, AppRole } from '../lib/types';
import { SuzhalLogo } from '../components/SuzhalLogo';
import { JourneyStrip } from '../components/JourneyStrip';
import { MurukkuIntroSplash } from '../components/MurukkuIntroSplash';
import { 
  ShoppingBag, 
  ShieldCheck, 
  Factory, 
  FileSpreadsheet, 
  TrendingUp, 
  ArrowRight, 
  Lock, 
  Smartphone, 
  Database,
  UserCheck
} from 'lucide-react';

const TEST_PERSONAS: { email: string; label: string; role: AppRole; desc: string }[] = [
  { email: 'admin@vibevault.local', label: 'Factory Admin', role: 'admin', desc: 'Order review, shortage check, GST invoices, dispatch, payments' },
  { email: 'supervisor@vibevault.local', label: 'Production Supervisor', role: 'production', desc: 'Flour purchase (60 kg) & BOM Murukku run (188 pkts, variances)' },
  { email: 'salesman_a@vibevault.local', label: 'Salesman A (Tamil Nadu)', role: 'salesman', desc: 'Retailer A 150 pkts mobile order entry & offline sync' },
  { email: 'salesman_b@vibevault.local', label: 'Salesman B (Karnataka)', role: 'salesman', desc: 'Distributor B 120 pkts order with 32-packet shortage alert' },
  { email: 'accountant@vibevault.local', label: 'Auditor & Accountant', role: 'accountant', desc: 'GSTR-1, stock movement ledger, batch costing, PDF exports' },
  { email: 'owner@vibevault.local', label: 'Managing Director (Owner)', role: 'owner', desc: 'Executive KPI dashboard, cost per packet, cash flow' },
];

export default function HomePage() {
  const [showIntro, setShowIntro] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loggingIn, setLoggingIn] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    getCurrentUserProfile().then(setProfile);
  }, []);

  async function handleFastSignIn(email: string) {
    try {
      setLoggingIn(email);
      await supabase.auth.signOut();
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: 'Password123!',
      });
      if (error) {
        alert(`Login failed: ${error.message}`);
        return;
      }
      const p = await getCurrentUserProfile();
      setProfile(p);
      if (p?.role === 'salesman') router.push('/salesman');
      else if (p?.role === 'admin') router.push('/admin');
      else if (p?.role === 'production') router.push('/production');
      else if (p?.role === 'accountant') router.push('/accountant');
      else if (p?.role === 'owner') router.push('/owner');
    } catch (e: any) {
      alert(`Error signing in: ${e.message}`);
    } finally {
      setLoggingIn(null);
    }
  }

  const portals = [
    {
      title: 'Salesman Mobile Portal',
      titleTa: 'விற்பனை நுழைவு',
      desc: 'Mobile-first field order entry (360px) with instant customer search, offline caching in localStorage, inline shortage alert, and idempotency key duplicate protection.',
      role: 'Salesman',
      href: '/salesman',
      icon: ShoppingBag,
      railColor: 'thread-rail-gold',
    },
    {
      title: 'Factory Admin Control Center',
      titleTa: 'தொழிற்சாலை நிர்வாகம்',
      desc: 'Order queue with real-time stock shortage evaluation, atomic approval, single-page printable GST invoices, dispatch confirmation, and traceable credit notes.',
      role: 'Factory Admin',
      href: '/admin',
      icon: ShieldCheck,
      railColor: 'thread-rail',
    },
    {
      title: 'Production Floor & Inward Intake',
      titleTa: 'உற்பத்தி & கொள்முதல்',
      desc: 'Material purchase inward (Flour 60 kg) and BOM-guided Murukku batch execution with Standard/Actual/Variance table and exact direct overhead absorption.',
      role: 'Supervisor',
      href: '/production',
      icon: Factory,
      railColor: 'thread-rail-variance',
    },
    {
      title: 'Auditor & Accounting Registers',
      titleTa: 'கணக்கு & தணிக்கை பதிவேடு',
      desc: 'Dense 32px tables for GSTR-1 outward tax, inward purchase register, source-linked stock ledger, trace thread drawer, and PDF/CSV export.',
      role: 'Accountant',
      href: '/accountant',
      icon: FileSpreadsheet,
      railColor: 'thread-rail',
    },
    {
      title: 'Managing Director Overview',
      titleTa: 'நிர்வாக இயக்குநர் மேலாண்மை',
      desc: 'Executive exceptions strip (Karnataka shortage 32, yield −6%, oil +5%), invoiced vs. pending order value, cash collected, and display cost per packet (~₹30.90).',
      role: 'Owner',
      href: '/owner',
      icon: TrendingUp,
      railColor: 'thread-rail-shortage',
    },
  ];

  return (
    <>
      {showIntro && (
        <MurukkuIntroSplash onComplete={() => setShowIntro(false)} />
      )}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-12">
      
      {/* Suzhal Section 3.4: Two-Column Hero with Single Gold Spiral Stroke Draw */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center pt-2">
        
        {/* Left Column: Suzhal Wordmark Large, Animated 1.2s Spiral Stroke, Exact Tagline */}
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EEF2F9] border border-[#23386B]/20 text-[#23386B] text-xs font-bold uppercase tracking-wider">
            CDI NIT Trichy Internship Project
          </div>

          <div>
            {/* The Signature Suzhal Wordmark Large */}
            <SuzhalLogo size="hero" showThread={false} />

            {/* Single Gold Spiral Stroke (Draws once over 1.2s via stroke-dashoffset, then rests) */}
            <div className="w-full max-w-md h-12 my-2 overflow-visible" style={{ maxWidth: '460px', height: '48px' }}>
              <svg
                width="460"
                height="48"
                viewBox="0 0 460 48"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-full h-full overflow-visible"
                style={{ maxWidth: '100%', height: 'auto', maxHeight: '48px' }}
                aria-hidden="true"
              >
                <path
                  d="M 4 24 Q 60 4 120 24 T 240 24 T 360 20 Q 400 16 430 28 C 445 34 455 24 450 14 C 442 4 424 6 422 18 C 420 30 438 38 450 34"
                  stroke="#D9A21B"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  className="animate-spiral-draw"
                />
              </svg>
            </div>

            {/* Official Tamil Tagline (Desktop 1-line, Mobile breaks after commas) */}
            <p className="font-tamil text-base sm:text-xl font-semibold text-[#1B1F2A] mt-2 leading-relaxed">
              <span className="hidden sm:inline">
                கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!
              </span>
              <span className="inline sm:hidden flex flex-col space-y-1">
                <span>கிராமத்து மணம்,</span>
                <span>பாட்டியின் கைப்பக்குவம்,</span>
                <span>அன்பும் மொறுமொறுப்பும்!</span>
              </span>
            </p>
          </div>

          <p className="text-sm sm:text-base text-[#4A5163] leading-relaxed max-w-xl">
            A specialized Order-to-Audit food manufacturing system. The single continuous strand of traceability connects raw ingredients directly to batch output, inventory cost layers, GST taxation, dispatch, and financial audit.
          </p>

          <div className="flex flex-wrap gap-3 pt-2">
            {profile ? (
              <Link
                href={`/${profile.role === 'accountant' ? 'accountant' : profile.role}`}
                className="inline-flex items-center gap-2 px-6 py-3.5 bg-[#23386B] hover:bg-[#1A2C56] text-white font-bold rounded-xl text-sm transition-colors duration-120 min-h-[48px]"
              >
                Open My Workspace ({profile.role}) <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-2 px-6 py-3.5 bg-[#23386B] hover:bg-[#1A2C56] text-white font-bold rounded-xl text-sm transition-colors duration-120 min-h-[48px]"
              >
                <UserCheck className="h-4 w-4" /> Go to Standard Sign In
              </Link>
            )}
            <Link
              href="/accountant"
              className="inline-flex items-center gap-2 px-6 py-3.5 bg-white hover:bg-[#F6F4EF] text-[#23386B] font-bold rounded-xl border border-[#23386B] text-sm transition-colors duration-120 min-h-[48px]"
            >
              Auditor Trace Register
            </Link>
            <button
              type="button"
              onClick={() => setShowIntro(true)}
              className="inline-flex items-center gap-1.5 px-4 py-3.5 bg-[#EEF2F9] hover:bg-[#D9E3F5] text-[#23386B] font-bold rounded-xl border border-[#23386B]/20 text-xs transition-colors duration-120 min-h-[48px]"
              title="Replay Murukku Crunch Intro Animation"
            >
              ✨ Replay Intro
            </button>
          </div>
        </div>

        {/* Right Column: 1-Click Evaluation Sign-in Card */}
        <div className="lg:col-span-5">
          <div className="suzhal-card p-6 border border-[#E2E4E9] thread-rail">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E4E9]">
              <div>
                <h2 className="text-base font-bold text-[#1B1F2A]">1-Click Persona Sign-In</h2>
                <p className="text-xs text-[#4A5163] mt-0.5">
                  Select any persona to inspect role workflows and verified benchmark state.
                </p>
              </div>
              <span className="font-mono text-[10px] bg-[#EEF2F9] text-[#23386B] px-2 py-0.5 rounded font-bold">
                EVALUATION
              </span>
            </div>

            <div className="mt-4 space-y-2.5">
              {TEST_PERSONAS.map((persona) => {
                const isLogging = loggingIn === persona.email;
                return (
                  <button
                    key={persona.email}
                    onClick={() => handleFastSignIn(persona.email)}
                    disabled={!!loggingIn}
                    className="w-full text-left p-3 rounded-lg border border-[#E2E4E9] hover:border-[#23386B] hover:bg-[#EEF2F9]/50 transition-all duration-120 flex items-center justify-between group min-h-[48px]"
                  >
                    <div className="pr-2">
                      <div className="text-xs font-bold text-[#1B1F2A] group-hover:text-[#23386B] flex items-center gap-1.5">
                        <span>{persona.label}</span>
                        <span className="text-[10px] uppercase font-mono px-1.5 py-0.2 rounded bg-gray-100 text-[#4A5163]">
                          {persona.role}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#4A5163] mt-0.5 line-clamp-1">
                        {persona.desc}
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-[#D9A21B] group-hover:translate-x-1 transition-transform shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

      </section>

      {/* Suzhal Section 3.4: The Four-Node Journey Strip */}
      <section className="bg-white rounded-xl border border-[#E2E4E9] p-6 shadow-none">
        <div className="text-center mb-2">
          <span className="text-xs font-bold font-tamil text-[#23386B] uppercase tracking-wider">
            தடமறிதல் பயணம் • Traceability Thread
          </span>
          <p className="text-xs text-[#4A5163]">
            Continuous strand connecting raw procurement, production variance, packaging, and dispatch.
          </p>
        </div>
        <JourneyStrip currentStep={4} />
      </section>

      {/* Role-Based Workspaces Grid */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-[#1B1F2A]">Role-Based Workspaces</h2>
          <p className="text-xs text-[#4A5163] mt-0.5">
            PostgreSQL Row Level Security and atomic stored procedures enforce access boundaries.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {portals.map((p) => {
            const Icon = p.icon;
            return (
              <Link
                key={p.href}
                href={p.href}
                className={`suzhal-card p-5 ${p.railColor} hover:border-[#23386B] transition-colors duration-120 flex flex-col justify-between group`}
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="w-10 h-10 rounded-lg bg-[#EEF2F9] text-[#23386B] flex items-center justify-center font-bold">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="text-[11px] font-bold text-[#4A5163] uppercase tracking-wider font-mono">
                      {p.role}
                    </span>
                  </div>

                  <div className="font-tamil font-bold text-xs text-[#23386B] mb-0.5">
                    {p.titleTa}
                  </div>
                  <h3 className="text-base font-bold text-[#1B1F2A] mb-1.5 group-hover:text-[#23386B] transition-colors">
                    {p.title}
                  </h3>
                  <p className="text-xs text-[#4A5163] leading-relaxed">
                    {p.desc}
                  </p>
                </div>

                <div className="mt-5 pt-3 border-t border-[#E2E4E9] flex items-center justify-between text-xs font-bold text-[#23386B]">
                  <span>Enter Workspace</span>
                  <ArrowRight className="h-4 w-4 text-[#D9A21B] group-hover:translate-x-1 transition-transform" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Technical Guarantees & Costing Summary */}
      <section className="bg-white rounded-xl p-6 border border-[#E2E4E9] space-y-4">
        <h2 className="text-base font-bold text-[#1B1F2A]">System Guarantees & Accounting Invariants</h2>
        
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-4 bg-[#F6F4EF] rounded-lg border border-[#E2E4E9] space-y-1">
            <span className="font-bold text-[#1B1F2A] flex items-center gap-1.5">
              <Database className="h-4 w-4 text-[#23386B]" /> Exact Integer Arithmetic
            </span>
            <p className="text-[#4A5163] leading-relaxed">
              All currency stored and processed in 64-bit integer paise (`BIGINT`). Zero floating point rounding error across FIFO layers and GST invoices.
            </p>
          </div>

          <div className="p-4 bg-[#F6F4EF] rounded-lg border border-[#E2E4E9] space-y-1">
            <span className="font-bold text-[#1B1F2A] flex items-center gap-1.5">
              <Lock className="h-4 w-4 text-[#1E7A4C]" /> PENDING_STOCK Enforcement
            </span>
            <p className="text-[#4A5163] leading-relaxed">
              Orders with shortages (Distributor B: 120 requested, 88 available, short 32) are strictly blocked from invoicing, dispatch, or payments at the DB trigger level.
            </p>
          </div>

          <div className="p-4 bg-[#F6F4EF] rounded-lg border border-[#E2E4E9] space-y-1">
            <span className="font-bold text-[#1B1F2A] flex items-center gap-1.5">
              <Smartphone className="h-4 w-4 text-[#D9A21B]" /> Offline Queue & Idempotency
            </span>
            <p className="text-[#4A5163] leading-relaxed">
              Salesman orders persist in localStorage when offline and sync safely using UUID idempotency keys, eliminating repeat duplicate bookings.
            </p>
          </div>
        </div>
      </section>

    </div>
    </>
  );
}
