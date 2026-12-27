export function BrandMark({
  className = 'w-6 h-6',
  inverted = false,
}: {
  className?: string;
  inverted?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M3.5 22.5C8.5 14.5 14.5 10.5 28.5 9.5"
        stroke={inverted ? '#FFFFFF' : '#0B1F3A'}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M6.5 24.5C12.5 19.5 18.5 17 28.5 16.5"
        stroke={inverted ? '#93C5FD' : '#0F52BA'}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M12.5 13L18.5 7.5L21 9.2"
        stroke={inverted ? '#FFFFFF' : '#0B1F3A'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
