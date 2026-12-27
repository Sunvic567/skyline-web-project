import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { PageRoute } from '../types.ts';
import { BrandMark } from './BrandMark.tsx';

interface SiteHeaderProps {
  activeRoute: PageRoute;
  onNavigate: (route: PageRoute) => void;
}

const NAV_ITEMS: Array<{ route: PageRoute; label: string }> = [
  { route: 'home', label: 'Home' },
  { route: 'status', label: 'Flight Status' },
  { route: 'booking', label: 'Manage Booking' },
  { route: 'alternatives', label: 'Alternatives' },
  { route: 'policies', label: 'Policies' },
];

export function SiteHeader({ activeRoute, onNavigate }: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const handleSelect = (route: PageRoute) => {
    setMenuOpen(false);
    onNavigate(route);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0]">
      <div className="max-w-[1200px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => handleSelect('home')}
          className="flex items-center gap-2.5 text-[#0B1F3A] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0F52BA] rounded-sm cursor-pointer"
        >
          <BrandMark className="w-6 h-6 shrink-0" />
          <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
            SkyBridge
          </span>
        </button>

        {/* Zone 2: Primary navigation links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#475569]"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeRoute === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => handleSelect(item.route)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0F52BA] rounded-sm ${
                  isActive
                    ? 'text-[#0B1F3A] font-semibold'
                    : 'hover:text-[#0B1F3A]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 -bottom-[17px] h-[2px] bg-[#0F52BA]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleSelect('support')}
            className={`hidden md:inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F52BA] ${
              activeRoute === 'support'
                ? 'bg-[#0B1F3A] text-white'
                : 'bg-[#0F52BA] text-white hover:bg-[#0B4399]'
            }`}
          >
            Support Agent
          </button>

          <button
            type="button"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg text-[#0B1F3A] hover:bg-[#F1F5F9] cursor-pointer"
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          aria-label="Mobile"
          className="md:hidden border-t border-[#E2E8F0] bg-white px-5 py-4 space-y-1"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeRoute === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => handleSelect(item.route)}
                className={`block w-full text-left px-3 py-3 text-sm font-medium rounded-lg transition-colors ${
                  isActive
                    ? 'bg-[#F1F5F9] text-[#0B1F3A] font-semibold'
                    : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0B1F3A]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <div className="pt-2">
            <button
              type="button"
              onClick={() => handleSelect('support')}
              className="w-full py-3 px-4 text-sm font-medium text-white bg-[#0F52BA] hover:bg-[#0B4399] rounded-lg transition-colors"
            >
              Support Agent
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
