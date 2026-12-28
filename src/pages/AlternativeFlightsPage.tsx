import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import type {
  AlternativeFlightRecord,
  Flight,
  TransactionReceipt,
  VerifiedBookingSession,
} from '../types.ts';
import { MEDIA } from '../lib/media.ts';
import { FlightStatusText, ResilientImage } from '../components/StatusText.tsx';
import { TransactionReceiptCard } from '../components/TransactionReceiptCard.tsx';

interface AlternativeFlightsPageProps {
  flights: Flight[];
  alternativeFlights: AlternativeFlightRecord[];
  verifiedSession: VerifiedBookingSession | null;
  initialDisruptedFlight?: string;
  onVerifyBooking: (
    reference: string,
    lastName: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onClearVerifiedSession: () => void;
  onRebook: (
    newFlightNumber: string
  ) => Promise<{ ok: boolean; receipt?: TransactionReceipt; error?: string }>;
  onAskAgent: (prompt: string) => void;
}

export function AlternativeFlightsPage({
  flights,
  alternativeFlights,
  verifiedSession,
  initialDisruptedFlight = 'SB204',
  onVerifyBooking,
  onClearVerifiedSession,
  onRebook,
  onAskAgent,
}: AlternativeFlightsPageProps) {
  const disruptedList = flights.filter(
    (f) => f.status === 'Cancelled' || f.status === 'Delayed'
  );

  const [selectedOriginFlightNum, setSelectedOriginFlightNum] = useState(
    initialDisruptedFlight || 'SB204'
  );
  const [verifyPnr, setVerifyPnr] = useState('');
  const [verifyLastName, setVerifyLastName] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [submittingFlight, setSubmittingFlight] = useState<string | null>(null);
  const [latestReceipt, setLatestReceipt] = useState<TransactionReceipt | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (initialDisruptedFlight) {
      setSelectedOriginFlightNum(initialDisruptedFlight);
      setFeedback(null);
    }
  }, [initialDisruptedFlight]);

  const activeBooking = verifiedSession?.booking;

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

  const handleInlineVerify = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedRef = verifyPnr.trim().toUpperCase();
    const cleanedLast = verifyLastName.trim();
    if (!cleanedRef || !cleanedLast) {
      setVerifyError('Enter both your PNR and matching surname to unlock rebooking.');
      return;
    }
    setVerifying(true);
    setVerifyError('');
    setFeedback(null);
    const result = await onVerifyBooking(cleanedRef, cleanedLast);
    setVerifying(false);
    if (result.ok) {
      setVerifyPnr('');
      setVerifyLastName('');
    } else {
      setVerifyError(result.error ?? 'Could not verify booking details.');
    }
  };

  const handleConfirmRebook = async (targetFlightNumber: string) => {
    if (!activeBooking) {
      setFeedback({
        type: 'error',
        message: 'Verify your booking reference and surname above before confirming a rebooking.',
      });
      return;
    }
    setSubmittingFlight(targetFlightNumber);
    setFeedback(null);
    setLatestReceipt(null);
    const result = await onRebook(targetFlightNumber);
    setSubmittingFlight(null);
    if (result.ok) {
      if (result.receipt) setLatestReceipt(result.receipt);
      setFeedback({
        type: 'success',
        message: `Reservation ${activeBooking.reference} has been atomically rebooked onto ${targetFlightNumber}. Seat inventory and booking receipt are updated.`,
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
            Compare replacement departures for cancelled or delayed flights. Verify your PNR and
            surname to execute a confirmed server-side rebooking with an immutable receipt.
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
                  <span className="font-mono">{df.flightNumber}</span> · {df.originCode} →{' '}
                  {df.destinationCode} ({df.status})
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

      {latestReceipt && <TransactionReceiptCard receipt={latestReceipt} />}

      {/* Affected Flight & Inline Verification Bar */}
      {sourceFlight && (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs text-[#64748B]">Original Affected Flight</p>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono tabular-nums text-xl font-bold text-[#0B1F3A]">
                  {sourceFlight.flightNumber}
                </span>
                <span className="text-sm text-[#334155]">
                  {sourceFlight.origin} ({sourceFlight.originCode}) → {sourceFlight.destination} (
                  {sourceFlight.destinationCode})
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
          </div>

          <div className="pt-4 border-t border-[#E2E8F0]">
            {activeBooking ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm text-[#0B1F3A]">
                  <ShieldCheck className="w-4 h-4 text-[#047857] shrink-0" aria-hidden="true" />
                  <span>
                    Ready to rebook <span className="font-mono font-semibold">{activeBooking.reference}</span>{' '}
                    ({activeBooking.flightNumber} · {activeBooking.status})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onClearVerifiedSession}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#334155] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  Switch / Lock Booking
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs font-medium text-[#334155]">
                  Verify your reservation to enable instant server-side rebooking (e.g.{' '}
                  <span className="font-mono">SB-8K4M2 / Rostova</span>)
                </p>
                <form
                  onSubmit={handleInlineVerify}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-3"
                >
                  <input
                    type="text"
                    value={verifyPnr}
                    onChange={(e) => {
                      setVerifyPnr(e.target.value);
                      if (verifyError) setVerifyError('');
                    }}
                    placeholder="PNR (e.g. SB-8K4M2)"
                    aria-label="Booking reference"
                    className="sm:col-span-4 h-10 px-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg font-mono text-sm text-[#0B1F3A] uppercase placeholder:normal-case placeholder:font-sans placeholder:text-[#64748B] focus:outline-none focus:border-[#0F52BA]"
                  />
                  <input
                    type="text"
                    value={verifyLastName}
                    onChange={(e) => {
                      setVerifyLastName(e.target.value);
                      if (verifyError) setVerifyError('');
                    }}
                    placeholder="Last name (e.g. Rostova)"
                    aria-label="Passenger last name"
                    className="sm:col-span-5 h-10 px-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus:outline-none focus:border-[#0F52BA]"
                  />
                  <button
                    type="submit"
                    disabled={verifying}
                    className="sm:col-span-3 h-10 px-4 bg-[#0B1F3A] hover:bg-[#1E293B] text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    {verifying ? 'Verifying…' : 'Verify Booking'}
                  </button>
                </form>
                {verifyError && (
                  <p className="text-xs text-[#B91C1C]" role="alert">
                    {verifyError}
                  </p>
                )}
              </div>
            )}
          </div>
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
              const alreadyOnThis = Boolean(
                activeBooking && activeBooking.flightNumber === alt.flightNumber
              );
              const isRefunded = activeBooking?.status === 'Refund Requested';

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
                        <span className="font-mono text-[#64748B]">
                          Priority #{record.priority}
                        </span>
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
                          `Compare ${alt.flightNumber} with other alternatives for ${sourceFlight?.flightNumber ?? 'SB204'}.`
                        )
                      }
                      className="px-4 py-2.5 text-sm font-medium text-[#0B1F3A] bg-white border border-[#CBD5E1] hover:border-[#0F52BA] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Ask Agent
                    </button>
                    {activeBooking ? (
                      <button
                        type="button"
                        disabled={
                          alreadyOnThis ||
                          isRefunded ||
                          alt.seatsAvailable <= 0 ||
                          submittingFlight === alt.flightNumber
                        }
                        onClick={() => handleConfirmRebook(alt.flightNumber)}
                        className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F52BA] hover:bg-[#0B4399] rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {alreadyOnThis
                          ? 'Currently Booked'
                          : isRefunded
                          ? 'Booking Refunded'
                          : submittingFlight === alt.flightNumber
                          ? 'Rebooking…'
                          : `Rebook on ${alt.flightNumber}`}
                        {!alreadyOnThis && !isRefunded && <ArrowRight className="w-4 h-4" />}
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
