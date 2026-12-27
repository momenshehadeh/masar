'use client';
import { useDeferredValue, useMemo, useState } from 'react';
import { cx } from './ui';

type Get<T> = (r: T) => string | number | null | undefined;
const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

/** كل كلمة مكتوبة لازم تكون موجودة، بأي ترتيب، بدون فرق بين أ/ا و ة/ه */
export function matches(text: string, query: string) {
  const t = norm(text);
  return norm(query).split(/\s+/).filter(Boolean).every((w) => t.includes(w));
}

/**
 * فلترة من رأس الجدول: خانة تحت اسم كل عمود. الفلترة على الجهاز فالنتيجة فورية.
 * th(key, label) خانة كتابة، و th(key, label, { select: true }) قائمة بالقيم الموجودة.
 */
export function useColFilters<T>(rows: T[] | undefined, cols: Record<string, Get<T>>) {
  const [f, setF] = useState<Record<string, string>>({});
  const live = useDeferredValue(f);
  const active = Object.entries(live).filter(([k, v]) => v && cols[k]);
  const filtered = useMemo(
    () => (active.length ? (rows ?? []).filter((r) => active.every(([k, v]) => (v.startsWith('=') ? String(cols[k](r) ?? '') === v.slice(1) : matches(String(cols[k](r) ?? ''), v)))) : rows ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, live],
  );
  const th = (key: string, label: React.ReactNode, o: { n?: boolean; select?: boolean } = {}) => {
    const v = f[key] ?? '';
    const set = (x: string) => setF((p) => ({ ...p, [key]: x }));
    const name = typeof label === 'string' ? label : key;
    return (
      <th key={key} className={o.n ? 'n' : undefined}>
        <div>{label}</div>
        {o.select ? (
          <select className={cx('th-filter no-print', v && 'on')} value={v} onChange={(e) => set(e.target.value)} aria-label={`فلترة ${name}`}>
            <option value="">الكل</option>
            {[...new Set((rows ?? []).map((r) => String(cols[key](r) ?? '')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar')).map((x) => <option key={x} value={`=${x}`}>{x}</option>)}
          </select>
        ) : (
          <input className={cx('th-filter no-print', v && 'on')} value={v} onChange={(e) => set(e.target.value)} placeholder="بحث" aria-label={`فلترة ${name}`} />
        )}
      </th>
    );
  };
  return { rows: filtered, th, active: active.length > 0, clear: () => setF({}) };
}

/** عدد النتائج + مسح الفلترة. ما بتختفي مع جدول فاضي، فبضل ممكن الرجوع */
export function ResultCount({ shown, total, active, clear }: { shown: number; total: number; active: boolean; clear: () => void }) {
  return (
    <div className="mb-2 flex items-center gap-3 text-xs text-muted" aria-live="polite">
      <span>النتائج: <b className="num text-fg">{shown}</b>{shown !== total && <> من <span className="num">{total}</span></>}</span>
      {active && <button type="button" className="font-medium text-brand-fg hover:underline" onClick={clear}>مسح الفلترة</button>}
    </div>
  );
}
