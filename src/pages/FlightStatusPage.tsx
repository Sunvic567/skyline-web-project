import { Fragment, useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Search } from 'lucide-react';
import type { Flight, FlightStatusType } from '../types.ts';
import { FlightStatusText } from '../components/StatusText.tsx';

interface FlightStatusPageProps {
  flights: Flight[];
  initialSearch?: string;
  onInspectAlternatives: (flightNumber: string) => void;
  onAskAgent: (prompt: string) => void;
}

const STATUS_FILTERS: Array<'All' | FlightStatusType> = [
  'All',
  'Cancelled',
  'Delayed',
  'Boarding',
  'On Time',
];

export function FlightStatusPage({
  flights,
  initialSearch = '',
  onInspectAlternatives,
  onAskAgent,
}: FlightStatusPageProps) {
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState<'All' | FlightStatusType>('All');
  const [expandedFlight, setExpandedFlight] = useState<string | null>('SB204');

  useEffect(() => {
    setSearch(initialSearch);
    if (initialSearch) {
      const exact = flights.find(
        (f) => f.flightNumber.toLowerCase() === initialSearch.trim().toLowerCase()
      );
      if (exact) setExpandedFlight(exact.flightNumber);
    }
  }, [initialSearch, flights]);

  const filteredFlights = useMemo(() => {
    const q = search.trim().toLowerCase();
    return flights.filter((f) => {
      if (statusFilter !== 'All' && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.flightNumber.toLowerCase().includes(q) ||
        f.origin.toLowerCase().includes(q) ||
        f.originCode.toLowerCase().includes(q) ||
        f.destination.toLowerCase().includes(q) ||
        f.destinationCode.toLowerCase().includes(q)
      );
    });
  }, [flights, search, statusFilter]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { All: flights.length };
    for (const status of STATUS_FILTERS) {
      if (status === 'All') continue;
      map[status] = flights.filter((f) => f.status === status).length;
    }
    return map;
  }, [flights]);

  return (
    <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-10 md:py-12 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#0F52BA]">Live Schedule · 26 December 2026</p>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#0B1F3A] tracking-tight">
            Flight Status
          </h1>
          <p className="text-sm md:text-base text-[#475569] max-w-2xl">
            Check real-time departure, arrival, gate, and disruption updates across the SkyBridge
            European network.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            onAskAgent('Give me a quick overview of all currently cancelled and delayed SkyBridge flights today.')
          }
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-[#CBD5E1] hover:border-[#0F52BA] text-sm font-medium text-[#0B1F3A] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start md:self-auto"
        >
          Ask AI Agent for summary
          <ArrowRight className="w-4 h-4 text-[#0F52BA]" />
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white border border-[#E2E8F0] rounded-2xl p-4">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search flight (SB204), origin, or destination..."
            aria-label="Filter flights"
            className="w-full h-10 pl-10 pr-4 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus:outline-none focus:border-[#0F52BA] focus:ring-2 focus:ring-[#0F52BA]/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
          {STATUS_FILTERS.map((status) => {
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-[#0B1F3A] shadow-sm'
                    : 'text-[#475569] hover:text-[#0B1F3A]'
                }`}
              >
                {status} <span className="font-mono tabular-nums text-[#64748B]">({counts[status] ?? 0})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Status Table */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
        {filteredFlights.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <p className="font-display text-lg font-semibold text-[#0B1F3A]">
              No flights match your search
            </p>
            <p className="text-sm text-[#475569]">
              Try searching for SB204, Amsterdam, London, or clear your status filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilter('All');
              }}
              className="px-4 py-2 text-sm font-medium text-[#0F52BA] hover:underline underline-offset-4 cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                  <th className="py-3.5 px-5 whitespace-nowrap">Flight</th>
                  <th className="py-3.5 px-5 whitespace-nowrap">Origin</th>
                  <th className="py-3.5 px-5 whitespace-nowrap">Destination</th>
                  <th className="py-3.5 px-5 whitespace-nowrap">Departure</th>
                  <th className="py-3.5 px-5 whitespace-nowrap">Arrival</th>
                  <th className="py-3.5 px-5 whitespace-nowrap">Status</th>
                  <th className="py-3.5 px-5 whitespace-nowrap">Alternative</th>
                  <th className="py-3.5 px-5 text-right whitespace-nowrap">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-sm">
                {filteredFlights.map((flight) => {
                  const isOpen = expandedFlight === flight.flightNumber;
                  return (
                    <Fragment key={flight.flightNumber}>
                      <tr
                        onClick={() =>
                          setExpandedFlight(isOpen ? null : flight.flightNumber)
                        }
                        className={`cursor-pointer transition-colors ${
                          isOpen ? 'bg-[#F8FAFC]' : 'hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <td className="py-4 px-5 font-mono tabular-nums font-semibold text-[#0B1F3A] whitespace-nowrap">
                          {flight.flightNumber}
                        </td>
                        <td className="py-4 px-5 text-[#0B1F3A] whitespace-nowrap">
                          {flight.origin}{' '}
                          <span className="font-mono text-xs text-[#64748B]">
                            {flight.originCode}
                          </span>
                        </td>
                        <td className="py-4 px-5 text-[#0B1F3A] whitespace-nowrap">
                          {flight.destination}{' '}
                          <span className="font-mono text-xs text-[#64748B]">
                            {flight.destinationCode}
                          </span>
                        </td>
                        <td className="py-4 px-5 font-mono tabular-nums whitespace-nowrap">
                          {flight.estimatedDeparture ? (
                            <span className="flex items-center gap-2">
                              <span className="line-through text-[#94A3B8]">
                                {flight.departure}
                              </span>
                              <span className="text-[#B45309] font-medium">
                                {flight.estimatedDeparture}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[#334155]">{flight.departure}</span>
                          )}
                        </td>
                        <td className="py-4 px-5 font-mono tabular-nums whitespace-nowrap">
                          {flight.estimatedArrival ? (
                            <span className="flex items-center gap-2">
                              <span className="line-through text-[#94A3B8]">
                                {flight.arrival}
                              </span>
                              <span className="text-[#B45309] font-medium">
                                {flight.estimatedArrival}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[#334155]">{flight.arrival}</span>
                          )}
                        </td>
                        <td className="py-4 px-5 whitespace-nowrap">
                          <FlightStatusText
                            status={flight.status}
                            delayMinutes={flight.delayMinutes}
                          />
                        </td>
                        <td className="py-4 px-5 font-mono tabular-nums text-[#0B1F3A] whitespace-nowrap">
                          {flight.alternativeFlight ?? '—'}
                        </td>
                        <td className="py-4 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? 'Collapse' : 'Expand'} details for ${flight.flightNumber}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedFlight(isOpen ? null : flight.flightNumber);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#475569] hover:text-[#0B1F3A] cursor-pointer"
                          >
                            {isOpen ? 'Hide' : 'View'}
                            {isOpen ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-[#F8FAFC]">
                          <td colSpan={8} className="px-5 py-5 border-t border-[#E2E8F0]">
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                              <div className="md:col-span-4 space-y-1">
                                <p className="text-xs text-[#64748B]">Operational Note</p>
                                <p className="text-sm text-[#0B1F3A] leading-relaxed">
                                  {flight.statusReason ??
                                    'Operating on normal scheduled slot with no disruption advisories.'}
                                </p>
                              </div>
                              <div className="md:col-span-4 grid grid-cols-2 gap-4 text-xs">
                                <div>
                                  <p className="text-[#64748B]">Aircraft</p>
                                  <p className="font-medium text-[#0B1F3A] mt-0.5">
                                    {flight.aircraft}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[#64748B]">Duration</p>
                                  <p className="font-mono tabular-nums font-medium text-[#0B1F3A] mt-0.5">
                                    {flight.duration}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[#64748B]">Terminal / Gate</p>
                                  <p className="font-mono tabular-nums font-medium text-[#0B1F3A] mt-0.5">
                                    {flight.terminal} · {flight.gate ?? 'TBD'}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[#64748B]">Open Seats</p>
                                  <p className="font-mono tabular-nums font-medium text-[#0B1F3A] mt-0.5">
                                    {flight.status === 'Cancelled'
                                      ? '0 (Cancelled)'
                                      : `${flight.seatsAvailable} remaining`}
                                  </p>
                                </div>
                              </div>
                              <div className="md:col-span-4 flex flex-wrap md:justify-end gap-3">
                                {(flight.status === 'Cancelled' ||
                                  flight.status === 'Delayed') && (
                                  <button
                                    type="button"
                                    onClick={() => onInspectAlternatives(flight.flightNumber)}
                                    className="px-4 py-2 text-sm font-medium text-white bg-[#0F52BA] hover:bg-[#0B4399] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    Alternative Flights
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    onAskAgent(
                                      `What is the current status and passenger policy for flight ${flight.flightNumber} from ${flight.origin} to ${flight.destination}?`
                                    )
                                  }
                                  className="px-4 py-2 text-sm font-medium text-[#0B1F3A] bg-white border border-[#CBD5E1] hover:border-[#0F52BA] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  Ask AI Agent
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
