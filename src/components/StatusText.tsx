import { useState } from 'react';
import { Plane } from 'lucide-react';
import type { BookingStatusType, FlightStatusType } from '../types.ts';

export function FlightStatusText({
  status,
  delayMinutes,
}: {
  status: FlightStatusType;
  delayMinutes?: number;
}) {
  const tone: Record<FlightStatusType, string> = {
    Cancelled: 'text-[#B91C1C]',
    Delayed: 'text-[#B45309]',
    Boarding: 'text-[#0F52BA]',
    'On Time': 'text-[#047857]',
  };

  return (
    <span className={`font-medium whitespace-nowrap ${tone[status]}`}>
      {status}
      {status === 'Delayed' && delayMinutes ? ` · +${delayMinutes}m` : ''}
    </span>
  );
}

export function BookingStatusText({ status }: { status: BookingStatusType }) {
  const tone: Record<BookingStatusType, string> = {
    'Disruption Affected': 'text-[#B91C1C]',
    Rebooked: 'text-[#0F52BA]',
    'Refund Requested': 'text-[#B45309]',
    Confirmed: 'text-[#047857]',
  };

  return <span className={`font-medium whitespace-nowrap ${tone[status]}`}>{status}</span>;
}

export function ResilientImage({
  src,
  alt,
  className = '',
  fallbackTitle,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#0B1F3A] via-[#163056] to-[#0F52BA] text-white p-6 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Plane className="w-8 h-8 mb-2 opacity-80" strokeWidth={1.5} />
        <span className="text-sm font-medium opacity-90 text-center">{fallbackTitle}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
