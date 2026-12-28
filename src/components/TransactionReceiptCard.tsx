import { CheckCircle2, ReceiptText } from 'lucide-react';
import type { TransactionReceipt } from '../types.ts';

interface TransactionReceiptCardProps {
  receipt: TransactionReceipt;
  compact?: boolean;
}

export function TransactionReceiptCard({ receipt, compact = false }: TransactionReceiptCardProps) {
  const isRebook = receipt.type === 'rebook';
  const formattedTime = (() => {
    const parsed = new Date(receipt.createdAt);
    return Number.isNaN(parsed.getTime()) ? receipt.createdAt : parsed.toLocaleString();
  })();

  return (
    <div
      className={`bg-white border border-[#A7F3D0] rounded-xl ${
        compact ? 'p-3.5 space-y-2.5' : 'p-4 md:p-5 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <ReceiptText className="w-4 h-4 text-[#047857] shrink-0" aria-hidden="true" />
          <div>
            <p className="text-xs font-semibold text-[#065F46]">
              {isRebook ? 'Rebooking Receipt' : 'Refund Receipt'}
            </p>
            <p className="font-mono tabular-nums text-[11px] text-[#0B1F3A] font-medium">
              {receipt.transactionId}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#047857]">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Committed
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 pt-2 border-t border-[#E2E8F0] text-xs">
        <div>
          <p className="text-[#64748B]">Booking</p>
          <p className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
            {receipt.bookingReference}
          </p>
        </div>

        {isRebook ? (
          <>
            <div>
              <p className="text-[#64748B]">Flight Change</p>
              <p className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                {receipt.previousFlightNumber ?? '—'} → {receipt.newFlightNumber ?? '—'}
              </p>
            </div>
            <div>
              <p className="text-[#64748B]">Seat / Fare Diff</p>
              <p className="font-mono tabular-nums text-[#0B1F3A]">
                {receipt.seat ?? 'Assigned'} · €{receipt.fareDifferenceEur.toFixed(0)}
              </p>
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="text-[#64748B]">Refund Amount</p>
              <p className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                €{(receipt.amountEur ?? 0).toFixed(2)}
              </p>
            </div>
            <div>
              <p className="text-[#64748B]">Flight</p>
              <p className="font-mono tabular-nums text-[#0B1F3A]">
                {receipt.previousFlightNumber ?? '—'}
              </p>
            </div>
          </>
        )}
      </div>

      {receipt.reason && (
        <p className="text-[11px] text-[#475569] leading-relaxed">{receipt.reason}</p>
      )}

      <p className="font-mono tabular-nums text-[10px] text-[#64748B]">
        Recorded by {receipt.actor} · {formattedTime}
      </p>
    </div>
  );
}
