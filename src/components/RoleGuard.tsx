'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getCurrentUserProfile, supabase } from '../lib/supabaseClient';
import { UserProfile, AppRole } from '../lib/types';
import { ShieldAlert, RefreshCw, LogIn } from 'lucide-react';
import Link from 'next/link';

interface RoleGuardProps {
  allowedRoles: AppRole[];
  children: React.ReactNode;
}

export function RoleGuard({ allowedRoles, children }: RoleGuardProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    async function checkAuth() {
      setLoading(true);
      const p = await getCurrentUserProfile();
      setProfile(p);
      setLoading(false);
    }
    checkAuth();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async () => {
      const p = await getCurrentUserProfile();
      setProfile(p);
      setLoading(false);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3" role="status" aria-live="polite">
        <RefreshCw className="h-8 w-8 text-amber-600 animate-spin" />
        <p className="text-sm text-gray-600 font-medium">Verifying authorized session...</p>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="max-w-md mx-auto my-12 p-6 bg-white border border-gray-200 rounded-xl shadow-sm text-center">
        <div className="h-12 w-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4">
          <LogIn className="h-6 w-6" />
        </div>
        <h2 className="text-xl font-bold text-gray-900 mb-2">Authentication Required</h2>
        <p className="text-sm text-gray-600 mb-6">
          You must be signed in with an authorized account to access this workspace.
        </p>
        <Link
          href="/login"
          className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 bg-amber-600 text-white font-medium rounded-lg hover:bg-amber-700 min-h-[44px]"
        >
          Sign In to Continue
        </Link>
      </div>
    );
  }

  if (!allowedRoles.includes(profile.role)) {
    return (
      <div className="max-w-lg mx-auto my-12 p-6 bg-white border border-rose-200 rounded-xl shadow-sm text-center">
        <div className="h-12 w-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="text-xl font-bold text-gray-900 mb-2">Access Restricted by Policy</h2>
        <p className="text-sm text-gray-600 mb-4">
          Your account is registered as <strong className="uppercase text-gray-900 font-semibold">{profile.role}</strong>. 
          This workspace is restricted to: <strong className="text-gray-900">{allowedRoles.join(', ')}</strong>.
        </p>
        <div className="bg-gray-50 p-4 rounded-lg text-xs text-gray-500 mb-6 text-left border border-gray-200">
          <span className="font-semibold block text-gray-700 mb-1">Row Level Security & RPC Protection:</span>
          Even if frontend buttons were displayed, PostgreSQL Row Level Security (RLS) and Security Definer checks strictly deny unauthorized write and read operations.
        </div>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href={`/${profile.role === 'accountant' ? 'accountant' : profile.role}`}
            className="inline-flex items-center justify-center px-4 py-2.5 bg-gray-800 text-white text-sm font-medium rounded-lg hover:bg-gray-900 min-h-[44px]"
          >
            Go to My Role Workspace
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center justify-center px-4 py-2.5 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 min-h-[44px]"
          >
            Switch Account
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
