export function Logo({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect width="40" height="40" rx="10" fill="#0f5d6e" />
      <path d="M9 27c5-1 6-7 11-7s6 6 11 5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <circle cx="9" cy="27" r="2.6" fill="#c2732a" />
      <circle cx="31" cy="25" r="2.6" fill="#fff" />
      <circle cx="20" cy="13" r="2" fill="#c2732a" />
    </svg>
  );
}
