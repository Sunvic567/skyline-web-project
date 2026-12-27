import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import type { AlternativeFlightRecord, Booking, Flight } from '../types.ts';
import { MEDIA } from '../lib/media.ts';
import { FlightStatusText, ResilientImage } from '../components/StatusText.tsx';

interface AlternativeFlightsPageProps {
  flights: Flight[];
  bookings: Booking[];
  alternativeFlights: AlternativeFlightRecord[];
  initialDisruptedFlight?: string;
  initialBookingRef?: string;
  onRebook: (
    reference: string,
    newFlightNumber: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onAskAgent: (prompt: string, bookingRef?: string) => void;
}

export function AlternativeFlightsPage({
  flights,
  bookings,
  alternativeFlights,
  initialDisruptedFlight = 'SB204',
  initialBookingRef = '',
  onRebook,
  onAskAgent,
}: AlternativeFlightsPageProps) {
  const disruptedList = flights.filter(
    (f) => f.status === 'Cancelled' || f.status === 'Delayed'
  );

  const [selectedOriginFlightNum, setSelectedOriginFlightNum] = useState(
    initialDisruptedFlight || 'SB204'
  );
  const [selectedBookingRef, setSelectedBookingRef] = useState(initialBookingRef || '');
  const [submittingFlight, setSubmittingFlight] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (initialDisruptedFlight) {
      setSelectedOriginFlightNum(initialDisruptedFlight);
      setFeedback(null);
    }
  }, [initialDisruptedFlight]);

  useEffect(() => {
    if (initialBookingRef) {
      setSelectedBookingRef(initialBookingRef);
    }
  }, [initialBookingRef]);

  const sourceFlight =
    flights.find((f) => f.flightNumber === selectedOriginFlightNum) ?? disruptedList[0];

  const alternatives: Array<{
    flight: Flight;
    record?: AlternativeFlightRecord;
  }> = sourceFlight
    ? (() => {
        const linked = alternativeFlights
          .filter((a) => a.originalFlightNumber === sourceFlight.flightNumber)
          .sort((a, b) => a.priority - b.priority);
        if (linked.length > 0) {
          return linked
            .map((rec) => {
              const flight = flights.find((f) => f.flightNumber === rec.replacementFlightNumber);
              return flight ? { flight, record: rec } : null;
            })
            .filter((x): x is { flight: Flight; record: AlternativeFlightRecord } => x !== null);
        }
        return flights
          .filter(
            (f) =>
              f.flightNumber !== sourceFlight.flightNumber &&
              f.origin === sourceFlight.origin &&
              f.destination === sourceFlight.destination &&
              f.status !== 'Cancelled'
          )
          .map((flight) => ({ flight }));
      })()
    : [];

  const matchingBookings = sourceFlight
    ? bookings.filter(
        (b) =>
          (b.flightNumber === sourceFlight.flightNumber ||
            b.originalFlightNumber === sourceFlight.flightNumber) &&
          b.status !== 'Refund Requested'
      )
    : [];

  const effectiveBookingRef =
    selectedBookingRef && matchingBookings.some((b) => b.reference === selectedBookingRef)
      ? selectedBookingRef
      : matchingBookings[0]?.reference ?? '';

  const handleConfirmRebook = async (targetFlightNumber: string) => {
    if (!effectiveBookingRef) {
      setFeedback({
        type: 'error',
        message: 'Select a passenger reservation above before confirming a rebooking.',
      });
      return;
    }
    setSubmittingFlight(targetFlightNumber);
    setFeedback(null);
    const result = await onRebook(effectiveBookingRef, targetFlightNumber);
    setSubmittingFlight(null);
    if (result.ok) {
      setFeedback({
        type: 'success',
        message: `Reservation ${effectiveBookingRef} has been rebooked onto ${targetFlightNumber}. Seat inventory and booking history are updated.`,
      });
    } else {
      setFeedback({
        type: 'error',
        message: result.error ?? 'Could not complete rebooking.',
      });
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-10 md:py-12 space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 space-y-3 flex flex-col justify-center">
          <p className="text-xs font-medium text-[#0F52BA]">Zero-Fee Disruption Recovery</p>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#0B1F3A] tracking-tight">
            Alternative Flights
          </h1>
          <p className="text-sm md:text-base text-[#475569] leading-relaxed max-w-xl">
            Compare replacement departures for cancelled or delayed flights. Change fees and fare
            differences are waived automatically, and checked bags are re-tagged on same-day
            SkyBridge connections.
          </p>
          <div className="flex flex-wrap gap-2 pt-2">
            {disruptedList.map((df) => {
              const active = sourceFlight?.flightNumber === df.flightNumber;
              return (
                <button
                  key={df.flightNumber}
                  type="button"
                  onClick={() => {
                    setSelectedOriginFlightNum(df.flightNumber);
                    setFeedback(null);
                  }}
                  className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                      : 'bg-white text-[#334155] border-[#E2E8F0] hover:border-[#94A3B8]'
                  }`}
                >
                  <span className="font-mono">{df.flightNumber}</span> · {df.originCode} → {df.destinationCode} ({df.status})
                </button>
              );
            })}
          </div>
        </div>
        <div className="lg:col-span-5 rounded-2xl overflow-hidden bg-[#E2E8F0] min-h-[190px]">
          <ResilientImage
            src={MEDIA.londonApproach}
            alt="Aircraft wing view descending above clouds toward London estuary"
            fallbackTitle="London Route Approach"
            className="w-full h-full object-cover aspect-[16/9] lg:aspect-auto lg:h-full"
          />
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-3 p-4 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
          role="status"
        >
          {feedback.type === 'success' && <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />}
          <p>{feedback.message}</p>
        </div>
      )}

      {/* Affected Flight & Passenger Selector */}
      {sourceFlight && (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1">
            <p className="text-xs text-[#64748B]">Original Affected Flight</p>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono tabular-nums text-xl font-bold text-[#0B1F3A]">
                {sourceFlight.flightNumber}
              </span>
              <span className="text-sm text-[#334155]">
                {sourceFlight.origin} ({sourceFlight.originCode}) → {sourceFlight.destination} ({sourceFlight.destinationCode})
              </span>
              <span className="text-sm font-mono tabular-nums text-[#64748B]">
                {sourceFlight.departure}–{sourceFlight.arrival}
              </span>
              <FlightStatusText
                status={sourceFlight.status}
                delayMinutes={sourceFlight.delayMinutes}
              />
            </div>
            {sourceFlight.statusReason && (
              <p className="text-xs text-[#475569]">{sourceFlight.statusReason}</p>
            )}
          </div>

          {matchingBookings.length > 0 && (
            <div className="md:w-80 shrink-0 space-y-1.5">
              <label
                htmlFor="booking-select"
                className="block text-xs font-medium text-[#475569]"
              >
                Rebook passenger reservation
              </label>
              <select
                id="booking-select"
                value={effectiveBookingRef}
                onChange={(e) => setSelectedBookingRef(e.target.value)}
                className="w-full h-10 px-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-sm text-[#0B1F3A] focus:outline-none focus:border-[#0F52BA]"
              >
                {matchingBookings.map((b) => (
                  <option key={b.reference} value={b.reference}>
                    {b.reference} — {b.passengerName} ({b.status})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Replacement Flight Options */}
      <div className="space-y-4">
        <h2 className="font-display text-xl font-bold text-[#0B1F3A]">
          Recommended Replacements ({alternatives.length})
        </h2>

        {alternatives.length === 0 ? (
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-10 text-center space-y-2">
            <p className="font-display font-semibold text-[#0B1F3A]">
              No direct replacement flights listed
            </p>
            <p className="text-sm text-[#475569]">
              Ask our AI Support Agent to search connecting routes or refund eligibility.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {alternatives.map(({ flight: alt, record }, idx) => {
              const isPrimary = record ? record.priority === 1 : idx === 0;
              const isAirportSwitch = record
                ? !record.isSameAirport
                : Boolean(sourceFlight && alt.destinationCode !== sourceFlight.destinationCode);
              const alreadyOnThis =
                effectiveBookingRef &&
                bookings.find((b) => b.reference === effectiveBookingRef)?.flightNumber ===
                  alt.flightNumber;

              return (
                <div
                  key={alt.flightNumber}
                  className={`bg-white border rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 ${
                    isPrimary ? 'border-[#0F52BA]/40' : 'border-[#E2E8F0]'
                  }`}
                >
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      {isPrimary && (
                        <span className="font-semibold text-[#0F52BA]">
                          Priority #{record?.priority ?? 1} · Recommended
                        </span>
                      )}
                      {!isPrimary && record && (
                        <span className="font-mono text-[#64748B]">Priority #{record.priority}</span>
                      )}
                      {isAirportSwitch && (
                        <span className="font-medium text-[#B45309]">
                          Nearby airport: {alt.destinationCode} ({alt.destination})
                        </span>
                      )}
                      <span className="text-[#64748B]">
                        {alt.aircraft} · {alt.terminal} · Gate {alt.gate ?? 'TBD'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
                      <span className="font-mono tabular-nums text-2xl font-bold text-[#0B1F3A]">
                        {alt.flightNumber}
                      </span>
                      <div className="flex items-baseline gap-2.5">
                        <span className="font-mono tabular-nums text-xl font-semibold text-[#0B1F3A]">
                          {alt.departure}
                        </span>
                        <span className="text-xs text-[#64748B]">{alt.originCode}</span>
                        <span className="text-[#94A3B8]">→</span>
                        <span className="font-mono tabular-nums text-xl font-semibold text-[#0B1F3A]">
                          {alt.arrival}
                        </span>
                        <span className="text-xs text-[#64748B]">{alt.destinationCode}</span>
                      </div>
                      <span className="font-mono tabular-nums text-xs text-[#64748B]">
                        {alt.duration}
                      </span>
                    </div>

                    {record?.reason && (
                      <p className="text-xs text-[#475569]">{record.reason}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#475569]">
                      <FlightStatusText status={alt.status} />
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {alt.seatsAvailable} seats available
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{record?.fareWaiverNote ?? 'Fare difference: €0 (waived)'}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onAskAgent(
                          `Compare ${alt.flightNumber} with other alternatives for my cancelled flight ${sourceFlight?.flightNumber ?? 'SB204'}${effectiveBookingRef ? ` (booking ${effectiveBookingRef})` : ''}.`,
                          effectiveBookingRef || undefined
                        )
                      }
                      className="px-4 py-2.5 text-sm font-medium text-[#0B1F3A] bg-white border border-[#CBD5E1] hover:border-[#0F52BA] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Ask Agent
                    </button>
                    {effectiveBookingRef ? (
                      <button
                        type="button"
                        disabled={
                          alreadyOnThis ||
                          alt.seatsAvailable <= 0 ||
                          submittingFlight === alt.flightNumber
                        }
                        onClick={() => handleConfirmRebook(alt.flightNumber)}
                        className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F52BA] hover:bg-[#0B4399] rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {alreadyOnThis
                          ? 'Currently Booked'
                          : submittingFlight === alt.flightNumber
                          ? 'Rebooking…'
                          : `Rebook on ${alt.flightNumber}`}
                        {!alreadyOnThis && <ArrowRight className="w-4 h-4" />}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onAskAgent(
                            `How do I rebook onto flight ${alt.flightNumber} from ${alt.origin} to ${alt.destination}?`
                          )
                        }
                        className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F52BA] hover:bg-[#0B4399] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Request Seat via Agent
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
