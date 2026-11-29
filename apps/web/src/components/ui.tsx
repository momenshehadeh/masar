'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CUR, fmtMoney, fmtQty, isNeg } from '@/lib/format';
import { Icon } from './icons';

export function cx(...xs: Array<string | false | null | undefined>) {
  return xs.filter(Boolean).join(' ');
}

/* ---------------- buttons ---------------- */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent' | 'success';
type Size = 'sm' | 'md' | 'lg' | 'xl';
const V: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-hover border-transparent',
  accent: 'bg-accent text-white hover:brightness-95 border-transparent',
  success: 'bg-ok text-white hover:brightness-95 border-transparent dark:text-[#0d1517]',
  secondary: 'bg-surface text-fg border-line-strong hover:bg-surface-2',
  ghost: 'bg-transparent text-fg border-transparent hover:bg-surface-3',
  danger: 'bg-bad text-white hover:brightness-95 border-transparent dark:text-[#0d1517]',
};
const S: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-5 text-base gap-2',
  xl: 'h-14 px-6 text-lg gap-2.5',
};
export function btnClass(variant: Variant = 'primary', size: Size = 'md', extra = '') {
  return cx('inline-flex items-center justify-center rounded-lg border font-medium transition select-none disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-fg', V[variant], S[size], extra);
}

export function Button({ variant = 'primary', size = 'md', loading, icon, className = '', children, disabled, ...rest }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean; icon?: string }) {
  return (
    <button {...rest} disabled={disabled || loading} className={btnClass(variant, size, className)}>
      {loading ? <Spinner size={size === 'sm' ? 14 : 18} /> : icon ? <Icon name={icon} size={size === 'sm' ? 14 : size === 'xl' ? 22 : 18} /> : null}
      {children}
    </button>
  );
}

export function LinkButton({ href, variant = 'secondary', size = 'md', icon, className = '', children, ...rest }:
  { href: string; variant?: Variant; size?: Size; icon?: string; className?: string; children?: React.ReactNode; target?: string; rel?: string }) {
  return (
    <Link href={href} className={btnClass(variant, size, className)} {...rest}>
      {icon && <Icon name={icon} size={size === 'sm' ? 14 : 18} />}
      {children}
    </Link>
  );
}

/* ---------------- feedback ---------------- */
export function Spinner({ size = 18, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={cx('spin', className)} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Loading({ rows = 5, className = '' }: { rows?: number; className?: string }) {
  return (
    <div className={cx('space-y-2', className)} aria-busy="true" aria-label="جارٍ التحميل">
      {Array.from({ length: rows }).map((_, i) => <div key={i} className="skeleton h-10" style={{ opacity: 1 - i * 0.12 }} />)}
    </div>
  );
}

export function ErrorBox({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-lg border border-bad/30 bg-bad-soft p-4 text-sm">
      <Icon name="alert" className="mt-0.5 text-bad" />
      <div className="flex-1 text-fg">{message}</div>
      {retry && <Button variant="secondary" size="sm" icon="refresh" onClick={retry}>إعادة المحاولة</Button>}
    </div>
  );
}

export function EmptyState({ title, hint, icon = 'box', action }: { title: string; hint?: string; icon?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-3 text-faint"><Icon name={icon} size={22} /></div>
      <div className="font-semibold">{title}</div>
      {hint && <div className="max-w-sm text-sm text-muted">{hint}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/* ---------------- layout ---------------- */
export function PageHeader({ title, subtitle, actions, back }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; back?: string }) {
  return (
    <div className="no-print mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back && (
          <Link href={back} className="mb-1 inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
            <Icon name="chevronRight" size={14} /> رجوع
          </Link>
        )}
        <h1 className="text-xl font-bold leading-tight sm:text-2xl">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = '', bodyClass = 'p-4', subtitle }:
  { title?: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cx('card', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            {title && <h2 className="text-sm font-semibold">{title}</h2>}
            {subtitle && <div className="text-xs text-muted">{subtitle}</div>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral' | 'brand' | 'accent';
const T: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-info-soft text-info',
  neutral: 'bg-surface-3 text-muted',
  brand: 'bg-brand-soft text-brand-fg',
  accent: 'bg-accent-soft text-accent',
};
export function Badge({ tone = 'neutral', children, dot, className = '' }: { tone?: Tone; children: React.ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', T[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function StatCard({ label, value, sub, tone = 'brand', icon, href }:
  { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: Tone; icon?: string; href?: string }) {
  const body = (
    <div className="card flex h-full items-start gap-3 p-4 transition hover:border-line-strong">
      {icon && <div className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', T[tone])}><Icon name={icon} size={20} /></div>}
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-muted">{label}</div>
        <div className="mt-1 truncate text-xl font-bold">{value}</div>
        {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
      </div>
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

/* ---------------- numbers ---------------- */
export function Money({ v, cur = false, signed = false, className = '', strong }: { v: string | number | null | undefined; cur?: boolean; signed?: boolean; className?: string; strong?: boolean }) {
  const neg = isNeg(v);
  return (
    <span className={cx('whitespace-nowrap', signed && neg && 'text-bad', strong && 'font-semibold', className)}>
      <span className="num">{fmtMoney(v)}</span>
      {cur && <span className="ms-1 text-[0.8em] font-normal text-muted">{CUR}</span>}
    </span>
  );
}

export function Qty({ v, unit, className = '' }: { v: string | number | null | undefined; unit?: string | null; className?: string }) {
  return (
    <span className={cx('whitespace-nowrap', className)}>
      <span className="num">{fmtQty(v)}</span>
      {unit && <span className="ms-1 text-xs text-muted">{unit}</span>}
    </span>
  );
}

export function Num({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <span className={cx('num', className)}>{children}</span>;
}

/* ---------------- form ---------------- */
export function Field({ label, hint, error, required, children, className = '' }:
  { label: React.ReactNode; hint?: React.ReactNode; error?: string | null; required?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1 block text-sm font-medium">
        {label}{required && <span className="ms-0.5 text-bad">*</span>}
      </span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-bad">{error}</span>}
    </label>
  );
}

export function Tabs<K extends string>({ tabs, value, onChange, className = '' }:
  { tabs: Array<{ key: K; label: string; count?: number | string | null }>; value: K; onChange: (k: K) => void; className?: string }) {
  return (
    <div role="tablist" className={cx('no-print -mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-line px-1', className)}>
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}
          className={cx('-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition',
            value === t.key ? 'border-brand-fg text-brand-fg' : 'border-transparent text-muted hover:text-fg')}>
          {t.label}
          {t.count !== undefined && t.count !== null && (
            <span className={cx('rounded-full px-1.5 text-xs num', value === t.key ? 'bg-brand-soft' : 'bg-surface-3')}>{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }:
  { open: boolean; onClose: () => void; title: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', h); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" className={cx('card flex max-h-[92dvh] w-full flex-col rounded-b-none sm:rounded-b-xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-muted hover:bg-surface-3 hover:text-fg" aria-label="إغلاق"><Icon name="x" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'بحث…', className = '' }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={cx('relative', className)}>
      <Icon name="search" size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-faint" />
      <input className="input ps-9" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  );
}

/* ---------------- tables ---------------- */
export function useSort<T>(rows: T[] | undefined, initial: { key: keyof T | string; dir: 'asc' | 'desc' }, numeric: string[] = []) {
  const [sort, setSort] = useState(initial);
  const sorted = useMemo(() => {
    if (!rows) return [];
    const k = sort.key as string;
    const isNum = numeric.includes(k);
    return [...rows].sort((a: any, b: any) => {
      const x = a[k]; const y = b[k];
      const c = isNum ? Number(x ?? 0) - Number(y ?? 0) : String(x ?? '').localeCompare(String(y ?? ''), 'ar');
      return sort.dir === 'asc' ? c : -c;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort.key, sort.dir]);
  const th = (key: string, label: React.ReactNode, cls = '') => (
    <th className={cx('sortable', cls)} onClick={() => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))}
      aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <span className="inline-flex items-center gap-1">{label}{sort.key === key && <span className="text-brand-fg">{sort.dir === 'desc' ? '▼' : '▲'}</span>}</span>
    </th>
  );
  return { sorted, sort, setSort, th };
}

/** حاوية جدول قابلة للتمرير مع رأس ثابت */
export function TableWrap({ children, tall, className = '' }: { children: React.ReactNode; tall?: boolean; className?: string }) {
  return <div className={cx('table-wrap', tall && 'tall', className)}>{children}</div>;
}
