/** شعار مسار: الخط المنحني (طريق المندوب من زبون لزبون) على مربع فيروزي. المصدر: brand/logo/masar-a-teal.svg */
export function Logo({ size = 32, className = '' }: { size?: number; className?: string }) {
  // الخط أسمك بالأحجام الصغيرة حتى يضل واضح
  const stroke = size <= 20 ? 5 : size <= 28 ? 4.4 : size <= 44 ? 3.8 : 3.6;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect width="40" height="40" rx="11" fill="#10a99b" />
      <path d="M8 28c6-1 6.5-8.5 12-8.5S26 27 32 25.5" fill="none" stroke="#fff" strokeWidth={stroke} strokeLinecap="round" />
    </svg>
  );
}
