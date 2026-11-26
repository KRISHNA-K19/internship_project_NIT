import type { Metadata } from 'next';
import { Anek_Tamil, Noto_Sans_Tamil, IBM_Plex_Sans, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';
import { Navbar } from '../components/Navbar';

const anekTamil = Anek_Tamil({
  subsets: ['tamil', 'latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-anek-tamil',
  display: 'swap',
});

const notoTamil = Noto_Sans_Tamil({
  subsets: ['tamil'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-noto-tamil',
  display: 'swap',
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ibm-sans',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'கைமணம் | Kaimanam Foods — Order-to-Audit Snack ERP',
  description: 'கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்! — Order-to-Audit Manufacturing ERP Prototype (CDI NIT Trichy)',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ta"
      className={`h-full bg-[#F6F4EF] ${anekTamil.variable} ${notoTamil.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <body className="min-h-full flex flex-col antialiased text-[#1B1F2A] bg-[#F6F4EF] font-sans">
        <Navbar />
        <main className="flex-1">
          {children}
        </main>
        <footer className="bg-white border-t border-[#E2E4E9] py-6 text-center text-xs text-[#4A5163] mt-12 print:hidden">
          <div className="max-w-7xl mx-auto px-4 space-y-1.5">
            <div className="flex items-center justify-center gap-2">
              <span className="font-tamil font-bold text-[#23386B] text-sm">கைமணம்</span>
              <span className="text-[#E2E4E9]">|</span>
              <span className="font-semibold text-[#1B1F2A]">Kaimanam Foods ERP — Murukku 200g Packaged Snacks</span>
            </div>
            <p className="font-tamil text-xs text-[#1B1F2A] font-medium leading-relaxed">
              கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!
            </p>
            <p className="text-[11px] text-[#4A5163]">
              Centre for Digital Infrastructure (CDI), NIT Tiruchirappalli Internship Project Evaluation.
            </p>
            <p className="text-[10px] text-[#4A5163]/80">
              All monetary values stored and processed in exact integer paise (`BIGINT`). Non-statutory prototype tax invoices.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
