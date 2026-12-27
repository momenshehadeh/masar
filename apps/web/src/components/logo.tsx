/** شعار رصّتنا: ثلاث صناديق مرصوصة فوق بعض. المصدر: brand/logo/rassetna.svg */
export function Logo({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect width="40" height="40" rx="11" fill="#0b7a71" />
      <rect x="8" y="22" width="11" height="10" rx="1.8" fill="#fff" />
      <rect x="21" y="22" width="11" height="10" rx="1.8" fill="#fff" />
      <rect x="14.5" y="9.5" width="11" height="10" rx="1.8" fill="#ff7a59" />
    </svg>
  );
}
