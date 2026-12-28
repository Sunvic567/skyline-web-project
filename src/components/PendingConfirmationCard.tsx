import { ShieldAlert, CheckCircle2, XCircle, Lock } from 'lucide-react';
import type { PendingTransactionConfirmation } from '../types.ts';

interface PendingConfirmationCardProps {
  confirmation: PendingTransactionConfirmation;
  verifiedForRef: boolean;
  busy: boolean;
  onConfirm: (confirmationId: string) => void;
  onDecline: (confirmationId: string) => void;
  onVerifyBooking: (reference: string) => void;
}

export function PendingConfirmationCard({
  confirmation,
  verifiedForRef,
  busy,
  onConfirm,
  onDecline,
  onVerifyBooking,
}: PendingConfirmationCardProps) {
  const isRebook = confirmation.type === 'rebook';
  const expiresLabel = (() => {
    const parsed = new Date(confirmation.expiresAt);
    return Number.isNaN(parsed.getTime())
      ? ''
      : parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  })();

  if (confirmation.status === 'confirmed') {
    return (
      <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-4 py-3 text-xs text-[#065F46] flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 shrink-0 text-[#047857]" aria-hidden="true" />
        <span>
          Confirmed by passenger for booking{' '}
          <span className="font-mono font-semibold">{confirmation.bookingReference}</span>.
        </span>
      </div>
    );
  }

  if (confirmation.status === 'declined') {
    return (
      <div className="bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-4 py-3 text-xs text-[#475569] flex items-center gap-2">
        <XCircle className="w-4 h-4 shrink-0 text-[#64748B]" aria-hidden="true" />
        <span>
          Declined. No changes were made to booking{' '}
          <span className="font-mono font-semibold">{confirmation.bookingReference}</span>.
        </span>
      </div>
    );
  }

  if (confirmation.status === 'expired') {
    return (
      <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-4 py-3 text-xs text-[#991B1B] flex items-center gap-2">
        <XCircle className="w-4 h-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
        <span>Confirmation request expired. Ask the assistant again to create a new request.</span>
      </div>
    );
  }

  return (
    <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#B45309] shrink-0" aria-hidden="true" />
          <div>
            <p className="text-xs font-semibold text-[#92400E]">
              {isRebook ? 'Confirm Flight Rebooking' : 'Confirm Full Refund Request'}
            </p>
            <p className="text-[11px] text-[#78350F]">
              No database changes happen until you click confirm below.
            </p>
          </div>
        </div>
        {expiresLabel && (
          <span className="font-mono tabular-nums text-[10px] text-[#92400E]">
            Expires {expiresLabel}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 pt-2 border-t border-[#FDE68A] text-xs">
        <div>
          <p className="text-[#92400E]">Booking</p>
          <p className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
            {confirmation.bookingReference}
          </p>
        </div>
        <div>
          <p className="text-[#92400E]">Passenger</p>
          <p className="font-medium text-[#0B1F3A]">{confirmation.passengerName}</p>
        </div>

        {isRebook ? (
          <>
            <div>
              <p className="text-[#92400E]">Flight Change</p>
              <p className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                {confirmation.previousFlightNumber} → {confirmation.newFlightNumber ?? '—'}
              </p>
            </div>
            {confirmation.route && (
              <div>
                <p className="text-[#92400E]">Route</p>
                <p className="font-medium text-[#0B1F3A]">{confirmation.route}</p>
              </div>
            )}
            {confirmation.schedule && (
              <div>
                <p className="text-[#92400E]">Schedule</p>
                <p className="font-mono tabular-nums text-[#0B1F3A]">{confirmation.schedule}</p>
              </div>
            )}
            <div>
              <p className="text-[#92400E]">Fare Diff</p>
              <p className="font-mono tabular-nums font-semibold text-[#047857]">
                €{confirmation.fareDifferenceEur.toFixed(0)}
              </p>
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="text-[#92400E]">Flight</p>
              <p className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                {confirmation.previousFlightNumber}
              </p>
            </div>
            <div>
              <p className="text-[#92400E]">Refund Amount</p>
              <p className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                €{(confirmation.amountEur ?? 0).toFixed(2)}
              </p>
            </div>
          </>
        )}
      </div>

      {confirmation.reason && (
        <p className="text-[11px] text-[#78350F] leading-relaxed">{confirmation.reason}</p>
      )}

      {verifiedForRef ? (
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(confirmation.confirmationId)}
            className="px-4 py-2 bg-[#0F52BA] hover:bg-[#0B4399] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            {busy
              ? 'Processing…'
              : isRebook
              ? `Confirm Rebooking to ${confirmation.newFlightNumber}`
              : 'Confirm Refund Request'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecline(confirmation.confirmationId)}
            className="px-4 py-2 bg-white border border-[#CBD5E1] hover:border-[#0B1F3A] text-xs font-medium text-[#0B1F3A] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            {isRebook ? 'Keep Current Flight' : 'Keep My Booking'}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <p className="text-[11px] text-[#92400E] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Verify booking {confirmation.bookingReference} first to authorize this action.
          </p>
          <button
            type="button"
            onClick={() => onVerifyBooking(confirmation.bookingReference)}
            className="px-3.5 py-1.5 bg-[#0B1F3A] hover:bg-[#1E293B] text-white text-xs font-medium rounded-lg transition-colors cursor-pointer"
          >
            Verify Booking
          </button>
        </div>
      )}
    </div>
  );
}
