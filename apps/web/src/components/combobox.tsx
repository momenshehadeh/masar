'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { matches } from './col-filter';
import { cx } from './ui';

export interface ComboItem { id: string; label: string; sub?: string; disabled?: boolean; /** نص إضافي للبحث لا يظهر (باركود، رمز SAP) */ search?: string }

/** قائمة اختيار قابلة للبحث (بديل select للقوائم الطويلة) */
export function Combobox({ items, value, onChange, placeholder = 'اختر…', className = '', required, ariaLabel }:
  { items: ComboItem[]; value: string; onChange: (id: string) => void; placeholder?: string; className?: string; required?: boolean; ariaLabel?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const selected = items.find((i) => i.id === value);

  const found = useMemo(() => (q.trim() ? items.filter((i) => matches(`${i.label} ${i.sub ?? ''} ${i.search ?? ''}`, q)) : items), [items, q]);
  const filtered = found.slice(0, 80);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  function pick(i: ComboItem) {
    if (i.disabled) return;
    onChange(i.id);
    setOpen(false);
    setQ('');
  }

  return (
    <div ref={ref} className={cx('relative', className)}>
      <input className="input" role="combobox" aria-expanded={open} aria-label={ariaLabel} required={required && !value}
        value={open ? q : selected?.label ?? ''} placeholder={selected ? selected.label : placeholder}
        onFocus={() => { setOpen(true); setQ(''); setHi(0); }}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, filtered.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter' && open && filtered[hi]) { e.preventDefault(); pick(filtered[hi]); }
          else if (e.key === 'Escape') setOpen(false);
        }} />
      {open && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-lg">
          {filtered.length === 0 && <li className="px-3 py-2 text-sm text-muted">لا نتائج</li>}
          {filtered.length > 0 && (q || found.length > 80) && <li className="px-3 py-1 text-xs text-muted">النتائج: <span className="num">{found.length}</span>{found.length > 80 && ' (اكتب أكثر لتضييق البحث)'}</li>}
          {filtered.map((i, idx) => (
            <li key={i.id} role="option" aria-selected={i.id === value} aria-disabled={i.disabled}
              onMouseDown={(e) => { e.preventDefault(); pick(i); }} onMouseEnter={() => setHi(idx)}
              className={cx('cursor-pointer px-3 py-2 text-sm', idx === hi && 'bg-surface-3', i.id === value && 'font-semibold text-brand-fg', i.disabled && 'cursor-not-allowed opacity-50')}>
              <div>{i.label}</div>
              {i.sub && <div className="text-xs text-muted">{i.sub}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
