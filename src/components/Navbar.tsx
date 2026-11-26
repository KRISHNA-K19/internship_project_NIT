'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { supabase, getCurrentUserProfile } from '../lib/supabaseClient';
import { UserProfile, AppRole } from '../lib/types';
import { SuzhalLogo } from './SuzhalLogo';
import { 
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
  { email: 'salesman_a@vibevault.local', label: 'Salesman A (Tamil Nadu)', role: 'salesman' },
  { email: 'salesman_b@vibevault.local', label: 'Salesman B (Karnataka)', role: 'salesman' },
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
    { href: '/salesman', label: 'விற்பனை / Salesman', icon: ShoppingBag, roles: ['salesman', 'admin', 'owner'] },
    { href: '/admin', label: 'நிர்வாகம் / Admin', icon: ShieldCheck, roles: ['admin', 'owner'] },
    { href: '/production', label: 'உற்பத்தி / Production', icon: Factory, roles: ['production', 'admin', 'owner'] },
    { href: '/accountant', label: 'கணக்கு / Audit', icon: FileSpreadsheet, roles: ['accountant', 'admin', 'owner'] },
    { href: '/owner', label: 'மேலாண்மை / Owner', icon: TrendingUp, roles: ['owner', 'admin'] },
  ];

  return (
    <header className="bg-white border-b border-[#E2E4E9] sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          
          {/* Suzhal Wordmark Logo */}
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5 group">
              <div className="py-1">
                <SuzhalLogo size="md" showThread={true} animatedThread={false} />
                <span className="text-[10px] text-[#4A5163] font-mono tracking-wider uppercase block -mt-0.5">
                  Order-to-Audit ERP
                </span>
              </div>
            </Link>

            {/* Network Sync Status */}
            <div className="hidden sm:flex items-center ml-2 pl-3 border-l border-[#E2E4E9]">
              {isOnline ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[#1E7A4C] font-semibold bg-[#EBF7F0] px-2 py-0.5 rounded-full border border-[#BDE7CC]">
                  <Wifi className="h-3 w-3 text-[#1E7A4C]" /> Online
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[#C2362B] font-semibold bg-[#FDF2F1] px-2 py-0.5 rounded-full border border-[#F5C6C2]">
                  <WifiOff className="h-3 w-3 text-[#C2362B]" /> Offline (Local Queue)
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
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-120 ${
                    isActive
                      ? 'bg-[#23386B] text-white shadow-none'
                      : isAllowed
                      ? 'text-[#4A5163] hover:text-[#1B1F2A] hover:bg-[#F6F4EF]'
                      : 'text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Quick Role Switcher for Evaluation */}
          <div className="hidden lg:flex items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="quick-role-select" className="text-xs text-[#4A5163] font-semibold">
                Role:
              </label>
              <select
                id="quick-role-select"
                disabled={switchingUser}
                value={profile?.email || ''}
                onChange={(e) => handleSwitchRole(e.target.value)}
                className="text-xs border border-[#E2E4E9] rounded-lg py-1.5 px-2 bg-[#F6F4EF] text-[#1B1F2A] focus:outline-none focus:ring-2 focus:ring-[#23386B] font-medium"
              >
                <option value="" disabled>Switch User...</option>
                {TEST_USERS.map((u) => (
                  <option key={u.email} value={u.email}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>

            {profile ? (
              <div className="flex items-center gap-2 pl-3 border-l border-[#E2E4E9]">
                <div className="text-right">
                  <div className="text-xs font-bold text-[#1B1F2A] leading-tight">
                    {profile.full_name}
                  </div>
                  <div className="text-[10px] uppercase font-bold text-[#23386B] tracking-wider">
                    {profile.role}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="p-1.5 text-[#4A5163] hover:text-[#C2362B] rounded-lg hover:bg-[#F6F4EF] transition-colors"
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#23386B] text-white hover:bg-[#1A2C56] transition-colors"
              >
                <UserCheck className="h-3.5 w-3.5" /> Sign In
              </Link>
            )}
          </div>

          {/* Mobile Menu Toggle */}
          <div className="flex md:hidden items-center gap-2">
            {!isOnline && (
              <span className="flex items-center text-xs text-[#C2362B] font-bold bg-[#FDF2F1] px-2 py-1 rounded-md border border-[#F5C6C2]">
                <WifiOff className="h-3 w-3 mr-1" /> Offline
              </span>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-lg text-[#1B1F2A] hover:bg-[#F6F4EF] min-h-[44px] min-w-[44px] flex items-center justify-center"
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
        <div className="md:hidden border-t border-[#E2E4E9] bg-white px-4 pt-3 pb-6 space-y-3">
          {profile && (
            <div className="bg-[#F6F4EF] p-3 rounded-lg border border-[#E2E4E9]">
              <div className="text-xs text-[#4A5163]">Signed in as:</div>
              <div className="text-sm font-bold text-[#1B1F2A]">{profile.full_name}</div>
              <div className="text-xs uppercase font-bold text-[#23386B]">{profile.role}</div>
            </div>
          )}

          <div>
            <label htmlFor="mobile-role-select" className="block text-xs font-bold text-[#1B1F2A] mb-1">
              Switch Test Role:
            </label>
            <select
              id="mobile-role-select"
              disabled={switchingUser}
              value={profile?.email || ''}
              onChange={(e) => handleSwitchRole(e.target.value)}
              className="w-full text-sm border border-[#E2E4E9] rounded-lg py-2.5 px-3 bg-[#F6F4EF] text-[#1B1F2A] font-medium min-h-[44px]"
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
                  className={`flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-semibold min-h-[44px] ${
                    isActive
                      ? 'bg-[#23386B] text-white'
                      : 'text-[#1B1F2A] hover:bg-[#F6F4EF]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {link.label}
                </Link>
              );
            })}
          </div>

          {profile ? (
            <div className="pt-2 border-t border-[#E2E4E9]">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 border border-[#C2362B] text-[#C2362B] rounded-lg text-sm font-bold hover:bg-[#FDF2F1] min-h-[44px]"
              >
                <LogOut className="h-4 w-4" /> Sign Out
              </button>
            </div>
          ) : (
            <div className="pt-2 border-t border-[#E2E4E9]">
              <Link
                href="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-[#23386B] text-white rounded-lg text-sm font-bold hover:bg-[#1A2C56] min-h-[44px]"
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
