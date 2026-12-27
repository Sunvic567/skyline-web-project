import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, Search } from 'lucide-react';
import type { Booking, Flight } from '../types.ts';
import { BookingStatusText, FlightStatusText } from '../components/StatusText.tsx';

interface ManageBookingPageProps {
  bookings: Booking[];
  flights: Flight[];
  initialReference?: string;
  onInspectAlternatives: (flightNumber: string, bookingRef: string) => void;
  onRequestRefund: (reference: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
  onAskAgent: (prompt: string, bookingRef?: string) => void;
}

export function ManageBookingPage({
  bookings,
  flights,
  initialReference = '',
  onInspectAlternatives,
  onRequestRefund,
  onAskAgent,
}: ManageBookingPageProps) {
  const [inputRef, setInputRef] = useState(initialReference || 'SB-8K4M2');
  const [selectedRef, setSelectedRef] = useState(initialReference || 'SB-8K4M2');
  const [error, setError] = useState('');
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundReason, setRefundReason] = useState('Cancelled flight — prefer full refund');
  const [refundSubmitting, setRefundSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (initialReference) {
      setInputRef(initialReference);
      setSelectedRef(initialReference);
      setError('');
      setFeedback(null);
    }
  }, [initialReference]);

  const activeBooking = bookings.find(
    (b) =>
      b.reference.toUpperCase() === selectedRef.trim().toUpperCase() ||
      b.reference.toUpperCase().replace('-', '') === selectedRef.trim().toUpperCase().replace('-', '')
  );

  const activeFlight = activeBooking
    ? flights.find((f) => f.flightNumber === activeBooking.flightNumber)
    : undefined;

  const canRefundFull = Boolean(
    activeBooking &&
      activeBooking.status !== 'Refund Requested' &&
      (activeFlight?.status === 'Cancelled' ||
        (activeFlight?.delayMinutes ?? 0) >= 300 ||
        activeBooking.cabin !== 'Economy Standard')
  );

  const handleLookup = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputRef.trim().toUpperCase();
    if (!trimmed) {
      setError('Enter a booking reference such as SB-8K4M2.');
      return;
    }
    const found = bookings.find(
      (b) =>
        b.reference.toUpperCase() === trimmed ||
        b.reference.toUpperCase().replace('-', '') === trimmed.replace('-', '')
    );
    if (!found) {
      setError(`No fictional reservation found for "${trimmed}". Select one of the sample references below.`);
      return;
    }
    setError('');
    setFeedback(null);
    setSelectedRef(found.reference);
  };

  const handleConfirmRefund = async () => {
    if (!activeBooking) return;
    setRefundSubmitting(true);
    setFeedback(null);
    const result = await onRequestRefund(activeBooking.reference, refundReason);
    setRefundSubmitting(false);
    setRefundOpen(false);
    if (result.ok) {
      setFeedback({
        type: 'success',
        message: `Full refund request submitted for ${activeBooking.reference} (€${activeBooking.ticketPriceEur}). Funds return in 3–7 business days.`,
      });
    } else {
      setFeedback({
        type: 'error',
        message: result.error ?? 'Unable to submit refund request.',
      });
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-10 md:py-12 space-y-8">
      <div className="space-y-2">
        <p className="text-xs font-medium text-[#0F52BA]">Reservations · Demo Passenger Database</p>
        <h1 className="font-display text-3xl md:text-4xl font-bold text-[#0B1F3A] tracking-tight">
          Manage Booking
        </h1>
        <p className="text-sm md:text-base text-[#475569] max-w-2xl">
          Retrieve a reservation to check passenger details, baggage allowance, disruption status,
          rebooking options, and refund eligibility.
        </p>
      </div>

      {/* Lookup Bar */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 md:p-6 space-y-4">
        <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={inputRef}
              onChange={(e) => {
                setInputRef(e.target.value);
                if (error) setError('');
              }}
              placeholder="Booking reference (e.g. SB-8K4M2)"
              aria-label="Booking reference"
              className="w-full h-11 pl-10 pr-4 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg font-mono text-sm text-[#0B1F3A] uppercase placeholder:normal-case placeholder:font-sans placeholder:text-[#64748B] focus:outline-none focus:border-[#0F52BA] focus:ring-2 focus:ring-[#0F52BA]/15"
            />
          </div>
          <button
            type="submit"
            className="h-11 px-6 bg-[#0F52BA] hover:bg-[#0B4399] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Retrieve Booking
          </button>
        </form>

        {error && (
          <p className="text-xs text-[#B91C1C]" role="alert">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs text-[#64748B] mr-1">Demo bookings:</span>
          {bookings.map((b) => {
            const active = activeBooking?.reference === b.reference;
            return (
              <button
                key={b.reference}
                type="button"
                onClick={() => {
                  setInputRef(b.reference);
                  setSelectedRef(b.reference);
                  setError('');
                  setFeedback(null);
                }}
                className={`px-3 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                    : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0] hover:border-[#94A3B8]'
                }`}
              >
                <span className="font-mono">{b.reference}</span> · {b.passengerName.split(' ')[0]} ({b.flightNumber})
              </button>
            );
          })}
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

      {/* Booking Dossier */}
      {activeBooking && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 space-y-6">
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 md:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-[#E2E8F0]">
                <div className="space-y-1">
                  <p className="font-mono tabular-nums text-xs text-[#64748B]">
                    Ref {activeBooking.reference} · Travel Date {activeBooking.travelDate}
                  </p>
                  <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">
                    {activeBooking.passengerName}
                  </h2>
                  <p className="text-sm text-[#475569]">
                    {activeBooking.cabin}
                    {activeBooking.loyaltyTier ? ` · ${activeBooking.loyaltyTier}` : ''}
                    {` · Seat ${activeBooking.seat}`}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs text-[#64748B] mb-1">Booking Status</p>
                  <BookingStatusText status={activeBooking.status} />
                </div>
              </div>

              {/* Flight Summary Block */}
              {activeFlight && (
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-mono tabular-nums text-sm font-semibold text-[#0B1F3A]">
                        Flight {activeFlight.flightNumber}
                        {activeBooking.originalFlightNumber &&
                          activeBooking.originalFlightNumber !== activeFlight.flightNumber && (
                            <span className="font-sans font-normal text-xs text-[#64748B] ml-2">
                              (rebooked from {activeBooking.originalFlightNumber})
                            </span>
                          )}
                      </p>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        {activeFlight.aircraft} · {activeFlight.terminal} · Gate {activeFlight.gate ?? 'TBD'}
                      </p>
                    </div>
                    <FlightStatusText
                      status={activeFlight.status}
                      delayMinutes={activeFlight.delayMinutes}
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
                    <div>
                      <p className="font-mono tabular-nums text-2xl font-semibold text-[#0B1F3A]">
                        {activeFlight.estimatedDeparture ?? activeFlight.departure}
                      </p>
                      <p className="text-xs text-[#475569]">
                        {activeFlight.origin} ({activeFlight.originCode})
                      </p>
                    </div>
                    <div className="flex-1 sm:px-6 flex items-center gap-3 text-xs text-[#64748B]">
                      <div className="flex-1 h-px bg-[#CBD5E1]" />
                      <span className="font-mono tabular-nums whitespace-nowrap">
                        {activeFlight.duration}
                      </span>
                      <div className="flex-1 h-px bg-[#CBD5E1]" />
                    </div>
                    <div className="sm:text-right">
                      <p className="font-mono tabular-nums text-2xl font-semibold text-[#0B1F3A]">
                        {activeFlight.estimatedArrival ?? activeFlight.arrival}
                      </p>
                      <p className="text-xs text-[#475569]">
                        {activeFlight.destination} ({activeFlight.destinationCode})
                      </p>
                    </div>
                  </div>

                  {activeFlight.statusReason && (
                    <p className="text-xs text-[#475569] pt-2 border-t border-[#E2E8F0]">
                      {activeFlight.statusReason}
                    </p>
                  )}
                </div>
              )}

              {/* Passenger Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm pt-2">
                <div className="space-y-1">
                  <p className="text-xs text-[#64748B]">Email Address</p>
                  <p className="text-[#0B1F3A]">{activeBooking.email}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-[#64748B]">Phone Number</p>
                  <p className="font-mono tabular-nums text-[#0B1F3A]">{activeBooking.phone}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-[#64748B]">Baggage Allowance</p>
                  <p className="text-[#0B1F3A]">{activeBooking.baggage}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-[#64748B]">Ticket Total</p>
                  <p className="font-mono tabular-nums text-[#0B1F3A]">
                    €{activeBooking.ticketPriceEur.toFixed(2)} (incl. taxes)
                  </p>
                </div>
              </div>
            </div>

            {/* Activity History */}
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 md:p-8 space-y-5">
              <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                Reservation Timeline
              </h3>
              <ol className="divide-y divide-[#F1F5F9]">
                {activeBooking.history.map((event, idx) => (
                  <li key={`${event.timestamp}-${idx}`} className="py-4 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold text-[#0B1F3A]">{event.title}</p>
                      <span className="font-mono tabular-nums text-xs text-[#64748B]">
                        {event.timestamp} · {event.actor}
                      </span>
                    </div>
                    <p className="text-sm text-[#475569] leading-relaxed">{event.detail}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          {/* Right Action Panel */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4">
              <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                Available Actions
              </h3>
              <p className="text-xs text-[#475569] leading-relaxed">
                {activeFlight?.status === 'Cancelled'
                  ? 'Because this flight is cancelled, you qualify for a free same-day rebooking or a 100% cash refund.'
                  : activeFlight?.status === 'Delayed'
                  ? 'This flight is delayed. You can inspect alternative departures or confirm meal/compensation eligibility.'
                  : 'Your reservation is confirmed. You can still review policy options or ask our AI assistant any question.'}
              </p>

              <div className="space-y-2.5 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    onAskAgent(
                      `Please check my booking ${activeBooking.reference} and explain my best options right now.`,
                      activeBooking.reference
                    )
                  }
                  className="w-full py-2.5 px-4 bg-[#0F52BA] hover:bg-[#0B4399] text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  Assist via AI Agent
                  <ArrowRight className="w-4 h-4" />
                </button>

                {activeFlight &&
                  activeBooking.status !== 'Refund Requested' && (
                    <button
                      type="button"
                      onClick={() =>
                        onInspectAlternatives(activeFlight.flightNumber, activeBooking.reference)
                      }
                      className="w-full py-2.5 px-4 bg-white border border-[#CBD5E1] hover:border-[#0F52BA] text-[#0B1F3A] text-sm font-medium rounded-lg transition-colors cursor-pointer"
                    >
                      View Replacement Flights
                    </button>
                  )}

                <button
                  type="button"
                  disabled={!canRefundFull}
                  onClick={() => setRefundOpen((prev) => !prev)}
                  className="w-full py-2.5 px-4 bg-white border border-[#E2E8F0] hover:border-[#B45309] text-[#334155] text-sm font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {activeBooking.status === 'Refund Requested'
                    ? 'Refund Already Requested'
                    : 'Request Full Refund'}
                </button>
              </div>

              {!canRefundFull && activeBooking.status !== 'Refund Requested' && (
                <p className="text-xs text-[#64748B]">
                  Full online refunds apply to cancelled flights, delays of 5+ hours, Economy Flex, or Business fares.
                </p>
              )}

              {refundOpen && (
                <div className="pt-4 mt-2 border-t border-[#E2E8F0] space-y-3">
                  <label className="block text-xs font-medium text-[#0B1F3A]">
                    Reason for refund
                    <input
                      type="text"
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      className="mt-1.5 w-full h-10 px-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-sm text-[#0B1F3A] focus:outline-none focus:border-[#0F52BA]"
                    />
                  </label>
                  <p className="text-xs text-[#475569]">
                    Confirming cancels {activeBooking.reference} and queues €
                    {activeBooking.ticketPriceEur.toFixed(2)} back to your original payment method.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={refundSubmitting}
                      onClick={handleConfirmRefund}
                      className="flex-1 py-2 px-3 bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {refundSubmitting ? 'Submitting…' : 'Confirm Refund'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRefundOpen(false)}
                      className="py-2 px-3 bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-medium rounded-lg transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
