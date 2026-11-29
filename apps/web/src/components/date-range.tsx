'use client';
import { monthStartISO, todayISO } from '@/lib/format';
import { cx } from './ui';

const PRESETS: Array<{ label: string; from: () => string; to: () => string }> = [
  { label: 'اليوم', from: () => todayISO(), to: () => todayISO() },
  { label: '7 أيام', from: () => todayISO(-6), to: () => todayISO() },
  { label: 'هذا الشهر', from: monthStartISO, to: () => todayISO() },
  { label: '30 يوماً', from: () => todayISO(-29), to: () => todayISO() },
  { label: '90 يوماً', from: () => todayISO(-89), to: () => todayISO() },
];

export function DateRange({ from, to, onChange, className = '' }: { from: string; to: string; onChange: (from: string, to: string) => void; className?: string }) {
  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      <div className="flex flex-wrap gap-1">
        {PRESETS.map((p) => {
          const on = p.from() === from && p.to() === to;
          return (
            <button key={p.label} type="button" onClick={() => onChange(p.from(), p.to())}
              className={cx('h-8 rounded-full border px-3 text-xs', on ? 'border-brand-fg bg-brand-soft font-semibold text-brand-fg' : 'border-line-strong text-muted hover:text-fg')}>
              {p.label}
            </button>
          );
        })}
      </div>
      <label className="flex items-center gap-1 text-xs text-muted">من<input type="date" className="input h-8 min-h-0 w-36 py-1" value={from} onChange={(e) => onChange(e.target.value, to)} /></label>
      <label className="flex items-center gap-1 text-xs text-muted">إلى<input type="date" className="input h-8 min-h-0 w-36 py-1" value={to} onChange={(e) => onChange(from, e.target.value)} /></label>
    </div>
  );
}
