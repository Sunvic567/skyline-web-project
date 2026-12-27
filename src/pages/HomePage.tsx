import { useState, type FormEvent } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import type { CompanyInfo, Flight, PageRoute, PolicyTopic } from '../types.ts';
import { MEDIA } from '../lib/media.ts';
import { FlightStatusText, ResilientImage } from '../components/StatusText.tsx';

interface HomePageProps {
  company: CompanyInfo | null;
  flights: Flight[];
  onNavigate: (route: PageRoute) => void;
  onSearchFlight: (query: string) => void;
  onLookupBooking: (reference: string) => void;
  onInspectAlternatives: (flightNumber: string) => void;
  onOpenPolicy: (topic: PolicyTopic) => void;
  onAskAgent: (prompt: string, bookingRef?: string) => void;
}

export function HomePage({
  company,
  flights,
  onNavigate,
  onSearchFlight,
  onLookupBooking,
  onInspectAlternatives,
  onOpenPolicy,
  onAskAgent,
}: HomePageProps) {
  const [searchMode, setSearchMode] = useState<'flight' | 'booking'>('flight');
  const [query, setQuery] = useState('');
  const [formError, setFormError] = useState('');

  const disruptedFlights = flights.filter(
    (f) => f.status === 'Cancelled' || f.status === 'Delayed'
  );
  const featuredCancelled = flights.find((f) => f.flightNumber === 'SB204');
  const featuredReplacement = flights.find((f) => f.flightNumber === 'SB208');

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) {
      setFormError(
        searchMode === 'flight'
          ? 'Enter a flight number (e.g. SB204) or city.'
          : 'Enter a booking reference (e.g. SB-8K4M2).'
      );
      return;
    }
    setFormError('');
    if (searchMode === 'flight') {
      onSearchFlight(cleaned);
    } else {
      onLookupBooking(cleaned);
    }
  };

  return (
    <div className="space-y-20 pb-8">
      {/* Hero Section: Full-width editorial split */}
      <section className="max-w-[1200px] mx-auto px-5 md:px-8 pt-8 md:pt-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between gap-8">
            <div className="space-y-5">
              <p className="text-xs font-medium text-[#0F52BA] tracking-wide">
                Amsterdam Schiphol Hub · European Short-Haul Network
              </p>
              <h1
                className="font-display font-bold text-[#0B1F3A] tracking-tight leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)' }}
              >
                Calm, immediate recovery when flights are disrupted.
              </h1>
              <p className="text-base md:text-[17px] text-[#334155] leading-relaxed max-w-xl">
                Check live flight departures, inspect your reservation, compare replacement seats,
                and resolve cancellations directly with our SkyBridge AI Support Agent.
              </p>
            </div>

            {/* Primary Flight Search / Booking Lookup Card */}
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 md:p-6">
              <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg w-fit mb-4">
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('flight');
                    setQuery('');
                    setFormError('');
                  }}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    searchMode === 'flight'
                      ? 'bg-white text-[#0B1F3A] shadow-sm'
                      : 'text-[#475569] hover:text-[#0B1F3A]'
                  }`}
                >
                  Flight Status
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('booking');
                    setQuery('');
                    setFormError('');
                  }}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    searchMode === 'booking'
                      ? 'bg-white text-[#0B1F3A] shadow-sm'
                      : 'text-[#475569] hover:text-[#0B1F3A]'
                  }`}
                >
                  Manage Booking
                </button>
              </div>

              <form onSubmit={handleSearchSubmit} className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search
                      className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        if (formError) setFormError('');
                      }}
                      placeholder={
                        searchMode === 'flight'
                          ? 'Flight number or city (e.g. SB204, London)'
                          : 'Booking reference (e.g. SB-8K4M2)'
                      }
                      aria-label={
                        searchMode === 'flight' ? 'Search flight number or city' : 'Booking reference'
                      }
                      className="w-full h-11 pl-10 pr-4 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus:outline-none focus:border-[#0F52BA] focus:ring-2 focus:ring-[#0F52BA]/15"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-11 px-6 bg-[#0F52BA] hover:bg-[#0B4399] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {searchMode === 'flight' ? 'Find Flight' : 'Open Booking'}
                  </button>
                </div>

                {formError && (
                  <p className="text-xs text-[#B91C1C]" role="alert">
                    {formError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] pt-1">
                  <span>Try demo:</span>
                  {searchMode === 'flight' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onSearchFlight('SB204')}
                        className="font-mono text-[#0B1F3A] hover:text-[#0F52BA] underline underline-offset-2 cursor-pointer"
                      >
                        SB204 (Cancelled)
                      </button>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => onSearchFlight('SB405')}
                        className="font-mono text-[#0B1F3A] hover:text-[#0F52BA] underline underline-offset-2 cursor-pointer"
                      >
                        SB405 (Delayed)
                      </button>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => onSearchFlight('London')}
                        className="text-[#0B1F3A] hover:text-[#0F52BA] underline underline-offset-2 cursor-pointer"
                      >
                        Amsterdam → London
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onLookupBooking('SB-8K4M2')}
                        className="font-mono text-[#0B1F3A] hover:text-[#0F52BA] underline underline-offset-2 cursor-pointer"
                      >
                        SB-8K4M2 (Elena Rostova)
                      </button>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => onLookupBooking('SB-1N5Q4')}
                        className="font-mono text-[#0B1F3A] hover:text-[#0F52BA] underline underline-offset-2 cursor-pointer"
                      >
                        SB-1N5Q4 (Delayed)
                      </button>
                    </>
                  )}
                </div>
              </form>
            </div>
          </div>

          {/* Right Hero Photography */}
          <div className="lg:col-span-6 min-h-[280px] lg:min-h-0">
            <div className="relative h-full w-full rounded-2xl overflow-hidden bg-[#0B1F3A]">
              <ResilientImage
                src={MEDIA.heroAircraft}
                alt="SkyBridge Airlines modern jet parked at glass boarding gate at dawn"
                fallbackTitle="SkyBridge Airlines Fleet"
                className="w-full h-full object-cover aspect-[16/10] lg:aspect-auto lg:h-full"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#0B1F3A]/80 via-[#0B1F3A]/20 to-transparent"
              />
              <div className="absolute bottom-0 left-0 right-0 p-6 md:p-7 text-white flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-200 mb-1">Active travel advisory · 26 December 2026</p>
                  <p className="font-display text-lg md:text-xl font-semibold leading-snug">
                    {featuredCancelled
                      ? `Flight ${featuredCancelled.flightNumber} (${featuredCancelled.originCode} → ${featuredCancelled.destinationCode}) is cancelled`
                      : 'Weather restrictions affecting select Heathrow arrivals'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onAskAgent(
                      'My flight SB204 from Amsterdam to London was cancelled. What are my best replacement flights and refund rights?',
                      'SB-8K4M2'
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-white text-[#0B1F3A] hover:bg-slate-100 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
                >
                  Ask AI Agent
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Full-width Operational Strip */}
        <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#E2E8F0] border border-[#E2E8F0] rounded-2xl overflow-hidden">
          {[
            { label: 'Active Disruptions', value: `${disruptedFlights.length} flights`, sub: 'Today, 26 Dec 2026' },
            {
              label: 'Primary Recovery Flight',
              value: featuredReplacement ? `${featuredReplacement.flightNumber} · ${featuredReplacement.departure}` : 'SB208 · 17:45',
              sub: featuredReplacement ? `${featuredReplacement.seatsAvailable} seats open (AMS → LHR)` : 'AMS → LHR',
            },
            { label: 'Airports Served', value: `${company?.airports.length ?? 12} airports`, sub: 'Hub: Amsterdam Schiphol' },
            { label: 'Rebooking Waiver', value: '€0 fee', sub: 'Cancelled or delayed 60+ min' },
          ].map((item) => (
            <div key={item.label} className="bg-white p-5">
              <p className="text-xs text-[#64748B] mb-1">{item.label}</p>
              <p className="font-mono tabular-nums text-lg font-semibold text-[#0B1F3A]">
                {item.value}
              </p>
              <p className="text-xs text-[#475569] mt-0.5">{item.sub}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Live Disruptions Board Snapshot */}
      <section className="max-w-[1200px] mx-auto px-5 md:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-2xl md:text-3xl font-bold text-[#0B1F3A] tracking-tight">
              Disruption Watch & Fast Rebooking
            </h2>
            <p className="text-sm text-[#475569] mt-1">
              Passengers on affected flights can switch immediately or check policy entitlements.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('status')}
            className="text-sm font-medium text-[#0F52BA] hover:text-[#0B4399] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            View full departure board
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                  <th className="py-3.5 px-5 whitespace-nowrap">Flight</th>
                  <th className="py-3.5 px-5 whitespace-nowrap">Route</th>
                  <th className="py-3.5 px-5 whitespace-nowrap">Scheduled</th>
                  <th className="py-3.5 px-5 whitespace-nowrap">Status</th>
                  <th className="py-3.5 px-5 whitespace-nowrap">Replacement</th>
                  <th className="py-3.5 px-5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-sm">
                {disruptedFlights.map((flight) => (
                  <tr key={flight.flightNumber} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-4 px-5 font-mono tabular-nums font-semibold text-[#0B1F3A] whitespace-nowrap">
                      {flight.flightNumber}
                    </td>
                    <td className="py-4 px-5 text-[#334155] whitespace-nowrap">
                      {flight.origin} <span className="text-[#64748B] font-mono text-xs">{flight.originCode}</span>
                      <span className="mx-2 text-[#94A3B8]">→</span>
                      {flight.destination} <span className="text-[#64748B] font-mono text-xs">{flight.destinationCode}</span>
                    </td>
                    <td className="py-4 px-5 font-mono tabular-nums text-[#334155] whitespace-nowrap">
                      {flight.departure}–{flight.arrival}
                    </td>
                    <td className="py-4 px-5 whitespace-nowrap">
                      <FlightStatusText status={flight.status} delayMinutes={flight.delayMinutes} />
                    </td>
                    <td className="py-4 px-5 font-mono tabular-nums text-[#0B1F3A] whitespace-nowrap">
                      {flight.alternativeFlight ?? '—'}
                    </td>
                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onInspectAlternatives(flight.flightNumber)}
                        className="text-sm font-medium text-[#0F52BA] hover:text-[#0B4399] cursor-pointer"
                      >
                        See options
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Asymmetric Capabilities & Editorial Feature */}
      <section className="max-w-[1200px] mx-auto px-5 md:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 md:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#0F52BA]">Passenger Assistance Workflow</p>
              <h2 className="font-display text-2xl md:text-3xl font-bold text-[#0B1F3A] tracking-tight">
                How SkyBridge handles disruptions end to end
              </h2>
              <p className="text-sm md:text-base text-[#334155] leading-relaxed max-w-2xl">
                Instead of leaving passengers on hold, our support agent connects directly to the
                same flight inventory, reservation records, and policy rules shown across this site.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-[#E2E8F0]">
              <div className="space-y-2">
                <h3 className="font-display font-semibold text-[#0B1F3A] text-sm">
                  01. Check your booking
                </h3>
                <p className="text-xs text-[#475569] leading-relaxed">
                  Enter a reference such as SB-8K4M2 to inspect live disruption alerts, cabin rules, and bag transfers.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('booking')}
                  className="text-xs font-medium text-[#0F52BA] hover:underline underline-offset-2 pt-1 cursor-pointer"
                >
                  Open Manage Booking
                </button>
              </div>
              <div className="space-y-2">
                <h3 className="font-display font-semibold text-[#0B1F3A] text-sm">
                  02. Review policies
                </h3>
                <p className="text-xs text-[#475569] leading-relaxed">
                  Clear thresholds for cancellation refunds, 2-hour meal vouchers, and 3-hour compensation checks.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenPolicy('cancellation')}
                  className="text-xs font-medium text-[#0F52BA] hover:underline underline-offset-2 pt-1 cursor-pointer"
                >
                  Read Travel Policies
                </button>
              </div>
              <div className="space-y-2">
                <h3 className="font-display font-semibold text-[#0B1F3A] text-sm">
                  03. Rebook with the agent
                </h3>
                <p className="text-xs text-[#475569] leading-relaxed">
                  Confirm SB208 or another available flight inside chat; seats and ticket history update live.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('support')}
                  className="text-xs font-medium text-[#0F52BA] hover:underline underline-offset-2 pt-1 cursor-pointer"
                >
                  Launch AI Agent
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl overflow-hidden bg-[#E2E8F0]">
            <ResilientImage
              src={MEDIA.supportLounge}
              alt="Quiet SkyBridge passenger assistance lounge overlooking airport apron"
              fallbackTitle="Passenger Support Lounge"
              className="w-full h-full object-cover aspect-[4/3] lg:aspect-auto lg:h-full"
            />
          </div>
        </div>
      </section>

      {/* About SkyBridge & Airports Served */}
      <section className="max-w-[1200px] mx-auto px-5 md:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-6">
            <div className="rounded-2xl overflow-hidden bg-[#E2E8F0]">
              <ResilientImage
                src={MEDIA.amsterdamTerminal}
                alt="Amsterdam Schiphol modern glass departure terminal"
                fallbackTitle="Amsterdam Schiphol Hub"
                className="w-full aspect-[4/3] object-cover"
              />
            </div>
            <div className="space-y-3">
              <p className="text-xs font-medium text-[#0F52BA]">About SkyBridge Airlines</p>
              <h2 className="font-display text-2xl font-bold text-[#0B1F3A] tracking-tight">
                Built around Amsterdam Schiphol
              </h2>
              <p className="text-sm text-[#334155] leading-relaxed">
                {company?.about ??
                  'SkyBridge Airlines connects Amsterdam Schiphol with eleven major European business and leisure cities across twelve airports.'}
              </p>
              <p className="text-xs text-[#64748B]">
                Founded {company?.founded ?? 2018} · IATA {company?.iata ?? 'SB'} ·{' '}
                {company?.headquarters ?? 'Amsterdam Schiphol-Oost, Netherlands'}
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 md:p-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-5 border-b border-[#E2E8F0]">
              <div>
                <h3 className="font-display text-xl font-bold text-[#0B1F3A]">
                  Airports Served
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Direct flights operating from our Schiphol hub and European focus cities
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs text-[#475569]">
                {company?.airports.length ?? 12} stations
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 gap-x-8">
              {(company?.airports ?? []).map((airport) => (
                <div
                  key={airport.code}
                  className="py-3.5 border-b border-[#F1F5F9] flex items-baseline justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-medium text-[#0B1F3A]">
                      {airport.city}
                      <span className="text-xs text-[#64748B] font-normal"> · {airport.country}</span>
                    </p>
                    <p className="text-xs text-[#64748B]">
                      {airport.name} · {airport.terminal}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono tabular-nums text-sm font-semibold text-[#0F52BA]">
                      {airport.code}
                    </span>
                    {airport.role !== 'Destination' && (
                      <p className="text-[11px] text-[#64748B]">{airport.role}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
