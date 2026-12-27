import { useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import type {
  AlternativeFlightRecord,
  Booking,
  Flight,
  Passenger,
  TravelPolicy,
} from '../types.ts';
import { BookingStatusText, FlightStatusText } from './StatusText.tsx';

type CollectionKey =
  | 'flights'
  | 'bookings'
  | 'passengers'
  | 'alternative_flights'
  | 'airline_policies';

interface DataCollectionsPanelProps {
  flights: Flight[];
  bookings: Booking[];
  passengers: Passenger[];
  alternativeFlights: AlternativeFlightRecord[];
  policies: TravelPolicy[];
  onOpenBooking: (ref: string) => void;
  onOpenAlternatives: (flightNumber: string, bookingRef?: string) => void;
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  return `${local[0]}***@${domain}`;
}

function maskPhone(phone: string): string {
  const trimmed = phone.trim();
  if (trimmed.length <= 4) return '****';
  return `•••• ${trimmed.slice(-4)}`;
}

export function DataCollectionsPanel({
  flights,
  bookings,
  passengers,
  alternativeFlights,
  policies,
  onOpenBooking,
  onOpenAlternatives,
}: DataCollectionsPanelProps) {
  const [activeCollection, setActiveCollection] = useState<CollectionKey>('flights');
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();

  const tabs: Array<{ key: CollectionKey; label: string; count: number; description: string }> = [
    {
      key: 'flights',
      label: 'flights',
      count: flights.length,
      description: 'Flight schedules, routes, gates, seat capacity, and live disruption statuses.',
    },
    {
      key: 'bookings',
      label: 'bookings',
      count: bookings.length,
      description: 'Passenger reservations linked to passengers via passengerId for PNR + last-name verification.',
    },
    {
      key: 'passengers',
      label: 'passengers',
      count: passengers.length,
      description: 'Fictional passenger directory (email and phone masked in chat and table preview).',
    },
    {
      key: 'alternative_flights',
      label: 'alternative_flights',
      count: alternativeFlights.length,
      description: 'Priority-ranked replacement flight pairings read live by flight_info_agent.',
    },
    {
      key: 'airline_policies',
      label: 'airline_policies',
      count: policies.length,
      description: 'Official policy rules read live from Cloud Firestore by airline_policy_agent.',
    },
  ];

  const currentTab = tabs.find((t) => t.key === activeCollection) ?? tabs[0];

  const filteredFlights = useMemo(() => {
    if (!q) return flights;
    return flights.filter(
      (f) =>
        f.flightNumber.toLowerCase().includes(q) ||
        f.origin.toLowerCase().includes(q) ||
        f.destination.toLowerCase().includes(q) ||
        f.originCode.toLowerCase().includes(q) ||
        f.destinationCode.toLowerCase().includes(q) ||
        f.status.toLowerCase().includes(q)
    );
  }, [flights, q]);

  const filteredBookings = useMemo(() => {
    if (!q) return bookings;
    return bookings.filter(
      (b) =>
        b.reference.toLowerCase().includes(q) ||
        b.passengerName.toLowerCase().includes(q) ||
        (b.passengerId ?? '').toLowerCase().includes(q) ||
        b.flightNumber.toLowerCase().includes(q) ||
        b.status.toLowerCase().includes(q)
    );
  }, [bookings, q]);

  const filteredPassengers = useMemo(() => {
    if (!q) return passengers;
    return passengers.filter(
      (p) =>
        p.passengerId.toLowerCase().includes(q) ||
        p.fullName.toLowerCase().includes(q) ||
        p.loyaltyTier.toLowerCase().includes(q) ||
        p.homeAirport.toLowerCase().includes(q)
    );
  }, [passengers, q]);

  const filteredAlts = useMemo(() => {
    if (!q) return alternativeFlights;
    return alternativeFlights.filter(
      (a) =>
        a.altId.toLowerCase().includes(q) ||
        a.originalFlightNumber.toLowerCase().includes(q) ||
        a.replacementFlightNumber.toLowerCase().includes(q) ||
        a.reason.toLowerCase().includes(q)
    );
  }, [alternativeFlights, q]);

  const filteredPolicies = useMemo(() => {
    if (!q) return policies;
    return policies.filter(
      (p) =>
        p.id.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q)
    );
  }, [policies, q]);

  const switchTab = (key: CollectionKey) => {
    setActiveCollection(key);
    setQuery('');
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 md:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl font-bold text-[#0B1F3A]">
              Cloud Firestore Collections
            </h2>
            <p className="text-sm text-[#475569]">{currentTab.description}</p>
          </div>

          <div className="relative md:w-72 shrink-0">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Filter ${activeCollection}…`}
              aria-label={`Filter ${activeCollection}`}
              className="w-full h-10 pl-9 pr-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus:outline-none focus:border-[#0F52BA]"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-[#E2E8F0] pb-3">
          {tabs.map((tab) => {
            const active = tab.key === activeCollection;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => switchTab(tab.key)}
                className={`px-3.5 py-2 rounded-lg text-xs font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  active
                    ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                    : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0] hover:border-[#94A3B8]'
                }`}
              >
                {tab.label}
                <span className={active ? 'text-white/75 ml-2' : 'text-[#64748B] ml-2'}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="overflow-x-auto">
          {activeCollection === 'flights' && (
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-xs font-medium text-[#64748B]">
                  <th className="py-3 pr-4 whitespace-nowrap">Flight</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Route</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Schedule</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Status</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Seats</th>
                  <th className="py-3 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredFlights.map((f) => (
                  <tr key={f.flightNumber} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-3 pr-4 font-mono tabular-nums font-semibold text-[#0B1F3A] whitespace-nowrap">
                      {f.flightNumber}
                    </td>
                    <td className="py-3 pr-4 text-[#334155] whitespace-nowrap">
                      {f.originCode} → {f.destinationCode}
                      <span className="text-[#64748B] text-xs ml-2">Gate {f.gate ?? 'TBD'}</span>
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-xs text-[#475569] whitespace-nowrap">
                      {f.departure}–{f.arrival}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <FlightStatusText status={f.status} delayMinutes={f.delayMinutes} />
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-[#334155] whitespace-nowrap">
                      {f.seatsAvailable}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {f.status === 'Cancelled' || f.status === 'Delayed' ? (
                        <button
                          type="button"
                          onClick={() => onOpenAlternatives(f.flightNumber)}
                          className="text-xs font-medium text-[#0F52BA] hover:underline underline-offset-2 cursor-pointer"
                        >
                          See options
                        </button>
                      ) : (
                        <span className="text-xs text-[#94A3B8]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeCollection === 'bookings' && (
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-xs font-medium text-[#64748B]">
                  <th className="py-3 pr-4 whitespace-nowrap">PNR</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Passenger Link</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Flight</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Cabin & Seat</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Status</th>
                  <th className="py-3 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredBookings.map((b) => (
                  <tr key={b.reference} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-3 pr-4 font-mono tabular-nums font-semibold text-[#0B1F3A] whitespace-nowrap">
                      {b.reference}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span className="text-[#0B1F3A] font-medium">{b.passengerName}</span>
                      <span className="font-mono text-xs text-[#64748B] ml-2">
                        {b.passengerId ?? 'unlinked'}
                      </span>
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-[#334155] whitespace-nowrap">
                      {b.flightNumber}
                      {b.originalFlightNumber && b.originalFlightNumber !== b.flightNumber && (
                        <span className="text-xs text-[#64748B] ml-1.5">
                          (was {b.originalFlightNumber})
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-xs text-[#475569] whitespace-nowrap">
                      {b.cabin} · <span className="font-mono">{b.seat}</span>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <BookingStatusText status={b.status} />
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenBooking(b.reference)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0F52BA] hover:underline underline-offset-2 cursor-pointer"
                      >
                        View booking
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeCollection === 'passengers' && (
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-xs font-medium text-[#64748B]">
                  <th className="py-3 pr-4 whitespace-nowrap">passengerId</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Full Name</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Loyalty Tier</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Home</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Lang</th>
                  <th className="py-3 whitespace-nowrap">Masked Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredPassengers.map((p) => (
                  <tr key={p.passengerId} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-3 pr-4 font-mono tabular-nums font-semibold text-[#0B1F3A] whitespace-nowrap">
                      {p.passengerId}
                    </td>
                    <td className="py-3 pr-4 text-[#0B1F3A] font-medium whitespace-nowrap">
                      {p.fullName}
                    </td>
                    <td className="py-3 pr-4 text-[#334155] whitespace-nowrap">{p.loyaltyTier}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-[#475569] whitespace-nowrap">
                      {p.homeAirport}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-[#475569] uppercase whitespace-nowrap">
                      {p.preferredLanguage}
                    </td>
                    <td className="py-3 font-mono text-xs text-[#64748B] whitespace-nowrap">
                      {maskEmail(p.email)} · {maskPhone(p.phone)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeCollection === 'alternative_flights' && (
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-xs font-medium text-[#64748B]">
                  <th className="py-3 pr-4 whitespace-nowrap">Pair</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Priority</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Airport</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Waiver</th>
                  <th className="py-3 whitespace-nowrap">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredAlts.map((a) => (
                  <tr key={a.altId} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-3 pr-4 font-mono tabular-nums font-semibold text-[#0B1F3A] whitespace-nowrap">
                      {a.originalFlightNumber} → {a.replacementFlightNumber}
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-[#334155] whitespace-nowrap">
                      #{a.priority}
                    </td>
                    <td className="py-3 pr-4 text-xs whitespace-nowrap">
                      <span className={a.isSameAirport ? 'text-[#047857]' : 'text-[#B45309]'}>
                        {a.isSameAirport ? 'Same airport' : 'Co-terminal'}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-xs text-[#334155] whitespace-nowrap">
                      {a.fareWaiverNote}
                    </td>
                    <td className="py-3 text-xs text-[#475569]">{a.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeCollection === 'airline_policies' && (
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-xs font-medium text-[#64748B]">
                  <th className="py-3 pr-4 whitespace-nowrap">Policy ID</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Title</th>
                  <th className="py-3 pr-4 whitespace-nowrap">Rules</th>
                  <th className="py-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredPolicies.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F8FAFC] transition-colors align-top">
                    <td className="py-3.5 pr-4 font-mono font-semibold text-[#0B1F3A] whitespace-nowrap">
                      {p.id}
                    </td>
                    <td className="py-3.5 pr-4 font-medium text-[#0B1F3A] whitespace-nowrap">
                      {p.title}
                    </td>
                    <td className="py-3.5 pr-4 font-mono tabular-nums text-xs text-[#475569] whitespace-nowrap">
                      {p.highlights.length} rules
                      {p.eligibilityTable ? ' · table' : ''}
                    </td>
                    <td className="py-3.5 text-xs text-[#475569] leading-relaxed">{p.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
