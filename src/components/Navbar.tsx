'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { supabase, getCurrentUserProfile } from '../lib/supabaseClient';
import { UserProfile, AppRole } from '../lib/types';
import { 
  Building2, 
  ShoppingBag, 
  ShieldCheck, 
  Factory, 
  FileSpreadsheet, 
  TrendingUp, 
  LogOut, 
  UserCheck, 
  Wifi, 
  WifiOff, 
  Menu, 
  X 
} from 'lucide-react';

const TEST_USERS: { email: string; label: string; role: AppRole }[] = [
  { email: 'salesman_a@vibevault.local', label: 'Salesman A (TN)', role: 'salesman' },
  { email: 'salesman_b@vibevault.local', label: 'Salesman B (KA)', role: 'salesman' },
  { email: 'admin@vibevault.local', label: 'Factory Admin', role: 'admin' },
  { email: 'supervisor@vibevault.local', label: 'Production Supervisor', role: 'production' },
  { email: 'accountant@vibevault.local', label: 'Auditor & Accountant', role: 'accountant' },
  { email: 'owner@vibevault.local', label: 'Managing Director (Owner)', role: 'owner' },
];

export function Navbar() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [switchingUser, setSwitchingUser] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    async function loadUser() {
      const p = await getCurrentUserProfile();
      setProfile(p);
    }
    loadUser();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async () => {
      const p = await getCurrentUserProfile();
      setProfile(p);
    });

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOnline(navigator.onLine);

    return () => {
      subscription.unsubscribe();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  async function handleSwitchRole(email: string) {
    try {
      setSwitchingUser(true);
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
      setMobileMenuOpen(false);

      // Route to default page for user role
      if (p?.role === 'salesman') router.push('/salesman');
      else if (p?.role === 'admin') router.push('/admin');
      else if (p?.role === 'production') router.push('/production');
      else if (p?.role === 'accountant') router.push('/accountant');
      else if (p?.role === 'owner') router.push('/owner');
    } catch (e: any) {
      alert(`Error switching role: ${e.message}`);
    } finally {
      setSwitchingUser(false);
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    setProfile(null);
    router.push('/login');
  }

  const navLinks = [
    { href: '/salesman', label: 'Salesman', icon: ShoppingBag, roles: ['salesman', 'admin', 'owner'] },
    { href: '/admin', label: 'Factory Admin', icon: ShieldCheck, roles: ['admin', 'owner'] },
    { href: '/production', label: 'Production', icon: Factory, roles: ['production', 'admin', 'owner'] },
    { href: '/accountant', label: 'Auditor & Reports', icon: FileSpreadsheet, roles: ['accountant', 'admin', 'owner'] },
    { href: '/owner', label: 'Executive Insights', icon: TrendingUp, roles: ['owner', 'admin'] },
  ];

  return (
    <header className="bg-white border-b border-gray-200 sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          
          {/* Logo & Brand */}
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2">
              <div className="h-10 w-10 rounded-lg bg-amber-600 flex items-center justify-center text-white font-bold text-xl shadow-sm">
                V
              </div>
              <div>
                <span className="font-bold text-gray-900 tracking-tight text-lg block leading-none">
                  VibeVault Foods
                </span>
                <span className="text-xs text-amber-700 font-medium tracking-wide">
                  Order-to-Audit System
                </span>
              </div>
            </Link>

            {/* Online / Offline Status Badge */}
            <div className="hidden sm:flex items-center ml-4 pl-4 border-l border-gray-200">
              {isOnline ? (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200" title="Connected to network">
                  <Wifi className="h-3 w-3" /> Online
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs text-rose-700 font-medium bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200" title="Offline mode: orders cached locally">
                  <WifiOff className="h-3 w-3" /> Offline (Local Queue)
                </span>
              )}
            </div>
          </div>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center space-x-1" aria-label="Main Navigation">
            {navLinks.map((link) => {
              const Icon = link.icon;
              const isActive = pathname.startsWith(link.href);
              const isAllowed = !profile || link.roles.includes(profile.role);
              
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-amber-100 text-amber-900 font-semibold'
                      : isAllowed
                      ? 'text-gray-700 hover:text-amber-800 hover:bg-gray-100'
                      : 'text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {link.label}
                </Link>
              );
            })}
          </nav>

          {/* Profile & Fast Role Switcher */}
          <div className="hidden lg:flex items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="quick-role-select" className="text-xs text-gray-500 font-medium">
                Test Role:
              </label>
              <select
                id="quick-role-select"
                disabled={switchingUser}
                value={profile?.email || ''}
                onChange={(e) => handleSwitchRole(e.target.value)}
                className="text-xs border border-gray-300 rounded-md py-1.5 px-2 bg-gray-50 text-gray-800 focus:outline-none focus:ring-2 focus:ring-amber-500 font-medium"
              >
                <option value="" disabled>Switch Test User...</option>
                {TEST_USERS.map((u) => (
                  <option key={u.email} value={u.email}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>

            {profile ? (
              <div className="flex items-center gap-2 pl-3 border-l border-gray-200">
                <div className="text-right">
                  <div className="text-xs font-semibold text-gray-900 leading-tight">
                    {profile.full_name}
                  </div>
                  <div className="text-[10px] uppercase font-bold text-amber-700 tracking-wider">
                    {profile.role}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="p-1.5 text-gray-400 hover:text-gray-700 rounded-md hover:bg-gray-100"
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-amber-600 text-white hover:bg-amber-700"
              >
                <UserCheck className="h-3.5 w-3.5" /> Sign In
              </Link>
            )}
          </div>

          {/* Mobile menu button */}
          <div className="flex md:hidden items-center gap-2">
            {!isOnline && (
              <span className="flex items-center text-xs text-rose-700 font-semibold bg-rose-50 px-2 py-1 rounded-md border border-rose-200">
                <WifiOff className="h-3 w-3 mr-1" /> Offline
              </span>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-md text-gray-700 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-amber-500 min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>

        </div>
      </div>

      {/* Mobile Menu Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-gray-200 bg-white px-4 pt-2 pb-6 space-y-3 shadow-lg">
          
          {/* Current User in Mobile Menu */}
          {profile && (
            <div className="bg-amber-50 p-3 rounded-lg border border-amber-200 mb-2">
              <div className="text-xs text-amber-800">Signed in as:</div>
              <div className="text-sm font-bold text-gray-900">{profile.full_name}</div>
              <div className="text-xs uppercase font-semibold text-amber-700">{profile.role}</div>
            </div>
          )}

          {/* Quick role switcher for mobile testing */}
          <div>
            <label htmlFor="mobile-role-select" className="block text-xs font-semibold text-gray-700 mb-1">
              Switch Test Role (1-Click):
            </label>
            <select
              id="mobile-role-select"
              disabled={switchingUser}
              value={profile?.email || ''}
              onChange={(e) => handleSwitchRole(e.target.value)}
              className="w-full text-sm border border-gray-300 rounded-lg py-2.5 px-3 bg-gray-50 text-gray-900 font-medium min-h-[44px]"
            >
              <option value="" disabled>Select User Role...</option>
              {TEST_USERS.map((u) => (
                <option key={u.email} value={u.email}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1 pt-2">
            {navLinks.map((link) => {
              const Icon = link.icon;
              const isActive = pathname.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-3 px-3 py-3 rounded-lg text-base font-medium min-h-[44px] ${
                    isActive
                      ? 'bg-amber-600 text-white font-semibold'
                      : 'text-gray-800 hover:bg-gray-100'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {link.label}
                </Link>
              );
            })}
          </div>

          {profile ? (
            <div className="pt-2 border-t border-gray-200">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 border border-rose-300 text-rose-700 rounded-lg text-sm font-semibold hover:bg-rose-50 min-h-[44px]"
              >
                <LogOut className="h-4 w-4" /> Sign Out
              </button>
            </div>
          ) : (
            <div className="pt-2 border-t border-gray-200">
              <Link
                href="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-amber-600 text-white rounded-lg text-sm font-semibold hover:bg-amber-700 min-h-[44px]"
              >
                <UserCheck className="h-4 w-4" /> Sign In
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
