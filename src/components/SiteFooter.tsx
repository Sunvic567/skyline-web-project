import type { CompanyInfo, PageRoute } from '../types.ts';
import { BrandMark } from './BrandMark.tsx';

interface SiteFooterProps {
  company: CompanyInfo | null;
  onNavigate: (route: PageRoute) => void;
  onResetDemo: () => void;
  resetting: boolean;
}

export function SiteFooter({
  company,
  onNavigate,
  onResetDemo,
  resetting,
}: SiteFooterProps) {
  return (
    <footer className="bg-[#0B1F3A] text-white mt-20">
      <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-10 border-b border-white/10">
          <div className="md:col-span-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <BrandMark className="w-6 h-6 shrink-0" inverted />
              <span className="font-display text-lg font-bold tracking-tight">
                {company?.name ?? 'SkyBridge Airlines'}
              </span>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed max-w-md">
              {company?.tagline ??
                'Short-haul European aviation designed around transparent disruption recovery.'}
            </p>
            <p className="text-xs text-slate-400">
              {company?.fleetSummary ?? '24 aircraft · Amsterdam Schiphol Hub'}
            </p>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="text-sm font-semibold text-white">Pages</h3>
            <ul className="space-y-2 text-sm text-slate-300">
              {[
                { label: 'Home', route: 'home' as PageRoute },
                { label: 'Flight Status', route: 'status' as PageRoute },
                { label: 'Manage Booking', route: 'booking' as PageRoute },
                { label: 'Alternative Flights', route: 'alternatives' as PageRoute },
                { label: 'Travel Policies', route: 'policies' as PageRoute },
                { label: 'AI Support Agent', route: 'support' as PageRoute },
              ].map((item) => (
                <li key={item.route}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.route)}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="md:col-span-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Contact</h3>
            <div className="space-y-2 text-sm text-slate-300">
              <p className="font-mono tabular-nums text-xs md:text-sm">
                {company?.contact.phone ?? '+31 20 555 0148'}
              </p>
              <p className="text-xs md:text-sm">
                {company?.contact.emergencyLine ?? '+31 20 555 0199 (Disruption Desk)'}
              </p>
              <p>{company?.contact.email ?? 'support@skybridge-demo.example'}</p>
              <p className="text-xs text-slate-400">
                {company?.contact.hours ?? 'Daily 05:00 – 23:30 CET · 24/7 AI Disruption Agent'}
              </p>
              <p className="text-xs text-slate-400">
                {company?.contact.address ?? 'Evert van de Beekstraat 202, 1118 CP Schiphol, Netherlands'}
              </p>
            </div>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-slate-400">
          <p>
            © 2026 SkyBridge Airlines · Fictional demonstration data for disruption assistance showcase
          </p>
          <button
            type="button"
            onClick={onResetDemo}
            disabled={resetting}
            className="text-slate-300 hover:text-white underline underline-offset-4 transition-colors self-start sm:self-auto cursor-pointer disabled:opacity-50"
          >
            {resetting ? 'Resetting demo data…' : 'Reset demo bookings & seats'}
          </button>
        </div>
      </div>
    </footer>
  );
}
