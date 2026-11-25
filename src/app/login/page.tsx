'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, getCurrentUserProfile } from '../../lib/supabaseClient';
import { AppRole } from '../../lib/types';
import { LogIn, Shield, ShoppingBag, Factory, FileSpreadsheet, TrendingUp, AlertCircle } from 'lucide-react';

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

      const { data, error } = await supabase.auth.signInWithPassword({
        email: loginEmail,
        password: password,
      });

      if (error) {
        throw error;
      }

      const profile = await getCurrentUserProfile();
      if (defaultRoute) {
        router.push(defaultRoute);
      } else if (profile?.role === 'salesman') {
        router.push('/salesman');
      } else if (profile?.role === 'admin') {
        router.push('/admin');
      } else if (profile?.role === 'production') {
        router.push('/production');
      } else if (profile?.role === 'accountant') {
        router.push('/accountant');
      } else if (profile?.role === 'owner') {
        router.push('/owner');
      } else {
        router.push('/');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-[85vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-xl w-full space-y-8">
        
        {/* Brand Banner */}
        <div className="text-center">
          <div className="h-14 w-14 rounded-2xl bg-amber-600 flex items-center justify-center text-white font-black text-2xl shadow-md mx-auto mb-3">
            V
          </div>
          <h1 className="text-3xl font-black text-gray-900 tracking-tight">
            VibeVault Foods Portal
          </h1>
          <p className="text-sm text-gray-600 mt-1">
            Order-to-Audit Enterprise System for Packaged Snacks
          </p>
        </div>

        {/* 1-Click Fast Persona Switcher */}
        <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-gray-100 pb-3">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800">
              Instant Demo Logins (1-Click)
            </span>
            <span className="text-[11px] text-gray-500 font-mono">Password: Password123!</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {TEST_ACCOUNTS.map((acc) => {
              const Icon = acc.icon;
              return (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => handleLogin(acc.email, acc.route)}
                  className="text-left p-3.5 rounded-xl border border-gray-200 hover:border-amber-500 hover:bg-amber-50/50 transition-all flex items-start gap-3 group min-h-[50px]"
                >
                  <div className="h-9 w-9 rounded-lg bg-gray-100 text-gray-700 flex items-center justify-center group-hover:bg-amber-600 group-hover:text-white transition-colors shrink-0 mt-0.5">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-gray-900 group-hover:text-amber-900">
                      {acc.name}
                    </div>
                    <div className="text-[11px] text-gray-500 leading-tight mt-0.5 line-clamp-1">
                      {acc.roleDesc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Manual Credentials Sign In */}
        <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm">
          <h2 className="text-sm font-bold text-gray-900 mb-4">Or sign in with email</h2>

          {errorMsg && (
            <div className="mb-4 p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg flex items-center gap-2" role="alert">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={(e) => { e.preventDefault(); handleLogin(); }} className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold text-gray-700 mb-1">
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="salesman_a@vibevault.local"
                className="w-full text-sm border border-gray-300 rounded-lg p-2.5 focus:ring-2 focus:ring-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="login-pwd" className="block text-xs font-semibold text-gray-700 mb-1">
                Password
              </label>
              <input
                id="login-pwd"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full text-sm border border-gray-300 rounded-lg p-2.5 focus:ring-2 focus:ring-amber-500 focus:outline-none font-mono"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-gray-900 text-white font-bold text-sm rounded-lg hover:bg-gray-800 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]"
            >
              <LogIn className="h-4 w-4" />
              {loading ? 'Authenticating...' : 'Sign In'}
            </button>
          </form>
        </div>

      </div>
    </main>
  );
}
