'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, getCurrentUserProfile } from '../../lib/supabaseClient';
import { AppRole } from '../../lib/types';
import { SuzhalLogo } from '../../components/SuzhalLogo';
import { LogIn, Shield, ShoppingBag, Factory, FileSpreadsheet, TrendingUp, AlertCircle, ArrowRight } from 'lucide-react';

const TEST_ACCOUNTS: { email: string; name: string; role: AppRole; roleDesc: string; icon: any; route: string }[] = [
  {
    email: 'salesman_a@vibevault.local',
    name: 'Salesman A (Tamil Nadu)',
    role: 'salesman',
    roleDesc: 'Mobile field orders, offline cache & idempotency',
    icon: ShoppingBag,
    route: '/salesman',
  },
  {
    email: 'salesman_b@vibevault.local',
    name: 'Salesman B (Karnataka)',
    role: 'salesman',
    roleDesc: 'Mobile field orders, out-of-state IGST & shortage tracking',
    icon: ShoppingBag,
    route: '/salesman',
  },
  {
    email: 'admin@vibevault.local',
    name: 'Factory Admin',
    role: 'admin',
    roleDesc: 'Order approvals, shortage checks, GST invoices, dispatch, payments & credit notes',
    icon: Shield,
    route: '/admin',
  },
  {
    email: 'supervisor@vibevault.local',
    name: 'Production Supervisor',
    role: 'production',
    roleDesc: 'Inward purchase receipt & BOM production batch costing',
    icon: Factory,
    route: '/production',
  },
  {
    email: 'accountant@vibevault.local',
    name: 'Auditor & Accountant',
    role: 'accountant',
    roleDesc: 'Read-only GSTR-1, stock valuation, and receivables ageing',
    icon: FileSpreadsheet,
    route: '/accountant',
  },
  {
    email: 'owner@vibevault.local',
    name: 'Managing Director (Owner)',
    role: 'owner',
    roleDesc: 'Executive summary, cost per packet, low stock & yield variance alerts',
    icon: TrendingUp,
    route: '/owner',
  },
];

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('Password123!');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const router = useRouter();

  async function handleLogin(targetEmail?: string, defaultRoute?: string) {
    const loginEmail = targetEmail || email;
    if (!loginEmail || !password) return;

    try {
      setLoading(true);
      setErrorMsg(null);
      await supabase.auth.signOut();

      const { data, error } = await supabase.auth.signInWithPassword({
        email: loginEmail,
        password: password,
      });

      if (error) {
        throw error;
      }

      let targetPath = defaultRoute;
      if (!targetPath) {
        try {
          const profile = await getCurrentUserProfile();
          if (profile?.role === 'salesman') targetPath = '/salesman';
          else if (profile?.role === 'admin') targetPath = '/admin';
          else if (profile?.role === 'production') targetPath = '/production';
          else if (profile?.role === 'accountant') targetPath = '/accountant';
          else if (profile?.role === 'owner') targetPath = '/owner';
          else targetPath = '/';
        } catch {
          targetPath = '/';
        }
      }
      
      window.location.href = targetPath || '/';
    } catch (err: any) {
      setErrorMsg(err.message || 'Login failed. Please verify credentials.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16">
      
      {/* Brand Header with Exact Tamil Wordmark and Tagline */}
      <div className="text-center max-w-xl mx-auto mb-10">
        <SuzhalLogo size="hero" showThread={true} animatedThread={false} withTagline={true} />
        <div className="text-xs font-mono text-[#4A5163] uppercase tracking-wider mt-2">
          Secure Role-Based Authentication
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start max-w-5xl mx-auto">
        
        {/* Left Column: Direct Credentials Sign In Form */}
        <div className="lg:col-span-5 suzhal-card p-6 border border-[#E2E4E9] thread-rail">
          <h2 className="text-lg font-bold text-[#1B1F2A] mb-1">Account Sign In</h2>
          <p className="text-xs text-[#4A5163] mb-6">
            Enter registered email address and password to authenticate.
          </p>

          {errorMsg && (
            <div className="mb-5 p-3 rounded-lg bg-[#FDF2F1] border border-[#F5C6C2] flex items-start gap-2.5 text-xs text-[#C2362B]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleLogin();
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-bold text-[#1B1F2A] uppercase tracking-wider mb-1">
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@kaimanam.com"
                className="w-full px-3.5 py-3 border border-[#E2E4E9] rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#23386B] text-[#1B1F2A] min-h-[48px]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#1B1F2A] uppercase tracking-wider mb-1">
                Password
              </label>
              <input
                id="login-pwd"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-3.5 py-3 border border-[#E2E4E9] rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#23386B] text-[#1B1F2A] min-h-[48px]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 px-4 bg-[#23386B] hover:bg-[#1A2C56] text-white font-bold rounded-lg text-sm transition-colors flex items-center justify-center gap-2 min-h-[48px]"
            >
              <LogIn className="h-4 w-4" />
              {loading ? 'Authenticating...' : 'Sign In with Password'}
            </button>
          </form>
        </div>

        {/* Right Column: 1-Click Evaluation Persona Pass */}
        <div className="lg:col-span-7 suzhal-card p-6 border border-[#E2E4E9] thread-rail-gold">
          <div className="flex items-center justify-between pb-3 border-b border-[#E2E4E9]">
            <div>
              <h2 className="text-base font-bold text-[#1B1F2A]">1-Click Evaluation Personas</h2>
              <p className="text-xs text-[#4A5163]">
                Instant pass for testing role views, benchmark orders, shortages, and costing.
              </p>
            </div>
            <span className="font-mono text-[10px] bg-[#EEF2F9] text-[#23386B] px-2 py-0.5 rounded font-bold">
              1-CLICK
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {TEST_ACCOUNTS.map((acc) => {
              const Icon = acc.icon;
              return (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => handleLogin(acc.email, acc.route)}
                  className="p-3.5 text-left border border-[#E2E4E9] rounded-lg hover:border-[#23386B] hover:bg-[#EEF2F9]/50 transition-all duration-120 flex flex-col justify-between group min-h-[48px]"
                >
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="w-7 h-7 rounded bg-[#EEF2F9] text-[#23386B] flex items-center justify-center">
                        <Icon className="h-4 w-4" />
                      </div>
                      <span className="text-[10px] uppercase font-bold text-[#4A5163] font-mono">
                        {acc.role}
                      </span>
                    </div>

                    <div className="text-xs font-bold text-[#1B1F2A] group-hover:text-[#23386B] transition-colors">
                      {acc.name}
                    </div>
                    <div className="text-[11px] text-[#4A5163] mt-1 leading-snug line-clamp-2">
                      {acc.roleDesc}
                    </div>
                  </div>

                  <div className="mt-3 pt-2 border-t border-[#E2E4E9] flex items-center justify-between text-[11px] font-bold text-[#23386B]">
                    <span>Sign in as {acc.role}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#D9A21B] group-hover:translate-x-1 transition-transform" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

      </div>

    </div>
  );
}
