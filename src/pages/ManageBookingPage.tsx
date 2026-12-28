import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import type { TransactionReceipt, VerifiedBookingSession } from '../types.ts';
import { BookingStatusText, FlightStatusText } from '../components/StatusText.tsx';
import { TransactionReceiptCard } from '../components/TransactionReceiptCard.tsx';

interface ManageBookingPageProps {
  verifiedSession: VerifiedBookingSession | null;
  initialReference?: string;
  onVerifyBooking: (
    reference: string,
    lastName: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onClearVerifiedSession: () => void;
  onInspectAlternatives: (flightNumber: string) => void;
  onRequestRefund: (
    reason: string
  ) => Promise<{ ok: boolean; receipt?: TransactionReceipt; error?: string }>;
  onAskAgent: (prompt: string) => void;
}

export function ManageBookingPage({
  verifiedSession,
  initialReference = '',
  onVerifyBooking,
  onClearVerifiedSession,
  onInspectAlternatives,
  onRequestRefund,
  onAskAgent,
}: ManageBookingPageProps) {
  const [inputRef, setInputRef] = useState(initialReference);
  const [lastName, setLastName] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundReason, setRefundReason] = useState('Cancelled flight — prefer full refund');
  const [refundSubmitting, setRefundSubmitting] = useState(false);
  const [latestReceipt, setLatestReceipt] = useState<TransactionReceipt | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (initialReference) {
      setInputRef(initialReference);
      setError('');
    }
  }, [initialReference]);

  const activeBooking = verifiedSession?.booking;
  const activeFlight = verifiedSession?.flight;
  const activePassenger = verifiedSession?.passenger;
  const transactions = verifiedSession?.transactions ?? [];

  const canRefundFull = Boolean(
    activeBooking &&
      activeBooking.status !== 'Refund Requested' &&
      (activeFlight?.status === 'Cancelled' ||
        (activeFlight?.delayMinutes ?? 0) >= 300 ||
        activeBooking.cabin !== 'Economy Standard')
  );

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedRef = inputRef.trim().toUpperCase();
    const cleanedLast = lastName.trim();
    if (!cleanedRef || !cleanedLast) {
      setError('Enter both your booking reference (PNR) and passenger surname.');
      return;
    }
    setVerifying(true);
    setError('');
    setFeedback(null);
    setLatestReceipt(null);
    const result = await onVerifyBooking(cleanedRef, cleanedLast);
    setVerifying(false);
    if (result.ok) {
      setLastName('');
      setRefundOpen(false);
    } else {
      setError(result.error ?? 'We could not verify those booking details. Please check and try again.');
    }
  };

  const handleConfirmRefund = async () => {
    if (!activeBooking) return;
    setRefundSubmitting(true);
    setFeedback(null);
    const result = await onRequestRefund(refundReason);
    setRefundSubmitting(false);
    setRefundOpen(false);
    if (result.ok) {
      if (result.receipt) setLatestReceipt(result.receipt);
      setFeedback({
        type: 'success',
        message: `Full refund committed for ${activeBooking.reference} (€${activeBooking.ticketPriceEur.toFixed(2)}). Funds return in 3–7 business days.`,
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
        <p className="text-xs font-medium text-[#0F52BA]">Reservations · Server-Side Verification</p>
        <h1 className="font-display text-3xl md:text-4xl font-bold text-[#0B1F3A] tracking-tight">
          Manage Booking
        </h1>
        <p className="text-sm md:text-base text-[#475569] max-w-2xl">
          Verify your booking reference and surname on our server to view your reservation, masked
          contact details, disruption options, and committed transaction receipts.
        </p>
      </div>

      {/* Verification Form */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 md:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#334155]">
            <ShieldCheck className="w-4 h-4 text-[#0F52BA] shrink-0" aria-hidden="true" />
            <span>
              {activeBooking
                ? `Verified session active for ${activeBooking.reference} (in-memory only).`
                : 'No account required. Both PNR and matching surname are verified before any booking data is released.'}
            </span>
          </div>
          {activeBooking && (
            <button
              type="button"
              onClick={() => {
                onClearVerifiedSession();
                setLatestReceipt(null);
                setFeedback(null);
                setRefundOpen(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#334155] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Lock Booking
            </button>
          )}
        </div>

        <form onSubmit={handleVerifySubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-5">
            <label htmlFor="verify-pnr" className="sr-only">
              Booking reference
            </label>
            <input
              id="verify-pnr"
              type="text"
              value={inputRef}
              onChange={(e) => {
                setInputRef(e.target.value);
                if (error) setError('');
              }}
              placeholder="Booking reference (e.g. SB-8K4M2)"
              className="w-full h-11 px-4 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg font-mono text-sm text-[#0B1F3A] uppercase placeholder:normal-case placeholder:font-sans placeholder:text-[#64748B] focus:outline-none focus:border-[#0F52BA] focus:ring-2 focus:ring-[#0F52BA]/15"
            />
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="verify-surname" className="sr-only">
              Passenger surname
            </label>
            <input
              id="verify-surname"
              type="text"
              value={lastName}
              onChange={(e) => {
                setLastName(e.target.value);
                if (error) setError('');
              }}
              placeholder="Last name (e.g. Rostova)"
              className="w-full h-11 px-4 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus:outline-none focus:border-[#0F52BA] focus:ring-2 focus:ring-[#0F52BA]/15"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={verifying}
              className="w-full h-11 px-6 bg-[#0F52BA] hover:bg-[#0B4399] text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {verifying ? 'Verifying…' : 'Verify & Open'}
            </button>
          </div>
        </form>

        {error && (
          <p className="text-xs text-[#B91C1C]" role="alert">
            {error}
          </p>
        )}

        <p className="text-xs text-[#64748B]">
          Sample demo pairs: <span className="font-mono">ABC123 / Smith</span>,{' '}
          <span className="font-mono">SB-8K4M2 / Rostova</span>,{' '}
          <span className="font-mono">SB-1N5Q4 / Vermeer</span>.
        </p>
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

      {latestReceipt && <TransactionReceiptCard receipt={latestReceipt} />}

      {/* Booking Dossier (only rendered when server-verified) */}
      {!activeBooking ? (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-10 text-center space-y-2">
          <Lock className="w-6 h-6 text-[#64748B] mx-auto" aria-hidden="true" />
          <p className="font-display text-lg font-semibold text-[#0B1F3A]">
            Reservation details are protected
          </p>
          <p className="text-sm text-[#475569] max-w-md mx-auto">
            Enter both your PNR and matching surname above. Bookings are locked at the database
            level and only released by the server after verification.
          </p>
        </div>
      ) : (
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
                        {activeFlight.aircraft} · {activeFlight.terminal} · Gate{' '}
                        {activeFlight.gate ?? 'TBD'}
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm pt-2">
                <div className="space-y-1">
                  <p className="text-xs text-[#64748B]">Email Address (masked)</p>
                  <p className="font-mono text-[#0B1F3A]">
                    {activePassenger?.emailMasked ?? activeBooking.emailMasked}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-[#64748B]">Phone Number (masked)</p>
                  <p className="font-mono tabular-nums text-[#0B1F3A]">
                    {activePassenger?.phoneMasked ?? activeBooking.phoneMasked}
                  </p>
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

            {/* Transaction Receipts History */}
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 md:p-8 space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                  Committed Transaction Receipts
                </h3>
                <span className="font-mono tabular-nums text-xs text-[#64748B]">
                  {transactions.length} recorded
                </span>
              </div>
              {transactions.length === 0 ? (
                <p className="text-sm text-[#64748B]">
                  No rebooking or refund transactions have been executed on this reservation yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {transactions.map((tx) => (
                    <TransactionReceiptCard key={tx.transactionId} receipt={tx} compact />
                  ))}
                </div>
              )}
            </div>

            {/* Activity History */}
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 md:p-8 space-y-5">
              <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                Reservation Timeline
              </h3>
              <ol className="divide-y divide-[#F1F5F9]">
                {activeBooking.history.map((event, idx) => (
                  <li
                    key={`${event.timestamp}-${idx}`}
                    className="py-4 first:pt-0 last:pb-0 space-y-1"
                  >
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
                  : 'Your reservation is confirmed. You can review policy options or ask our AI assistant any question.'}
              </p>

              <div className="space-y-2.5 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    onAskAgent(
                      `Please check my verified booking ${activeBooking.reference} and explain my best options right now.`
                    )
                  }
                  className="w-full py-2.5 px-4 bg-[#0F52BA] hover:bg-[#0B4399] text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  Assist via AI Agent
                  <ArrowRight className="w-4 h-4" />
                </button>

                {activeFlight && activeBooking.status !== 'Refund Requested' && (
                  <button
                    type="button"
                    onClick={() => onInspectAlternatives(activeFlight.flightNumber)}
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
                  Full online refunds apply to cancelled flights, delays of 5+ hours, Economy Flex,
                  or Business fares.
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
                    {activeBooking.ticketPriceEur.toFixed(2)} inside an atomic server transaction.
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
