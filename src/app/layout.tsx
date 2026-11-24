import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Navbar } from '../components/Navbar';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'VibeVault Foods — Order-to-Audit Manufacturing System',
  description: 'Order-to-Audit ERP Prototype for Packaged Food Manufacturing (CDI NIT Trichy Internship)',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full bg-gray-50">
      <body className={`${inter.className} min-h-full flex flex-col antialiased text-gray-900`}>
        <Navbar />
        <div className="flex-1">
          {children}
        </div>
        <footer className="bg-white border-t border-gray-200 py-6 text-center text-xs text-gray-500 mt-12 print:hidden">
          <div className="max-w-7xl mx-auto px-4 space-y-1">
            <p className="font-semibold text-gray-700">
              VibeVault Foods ERP — Order-to-Audit Prototype (Murukku 200g Packaged Snacks)
            </p>
            <p>
              Centre for Digital Infrastructure (CDI), NIT Tiruchirappalli Internship Project Evaluation.
            </p>
            <p className="text-[11px] text-gray-400">
              All monetary values stored and processed in exact integer paise (`BIGINT`). Non-statutory prototype tax invoices.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
