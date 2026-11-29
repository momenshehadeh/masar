/** تنسيق الأرقام والمبالغ والتواريخ — بدون تحويل المبالغ إلى float */

type N = string | number | null | undefined;

function normalize(v: N): string {
  if (v === null || v === undefined || v === '') return '0';
  if (typeof v === 'number') return Number.isFinite(v) ? v.toFixed(6) : '0';
  return String(v).trim();
}

/** يجمّع الآلاف لنص رقمي، ويضبط عدد الخانات العشرية بالتقريب النصي (نصف للأعلى) */
export function fmtDecimal(v: N, decimals = 3, opts: { trim?: boolean; group?: boolean } = {}): string {
  let s = normalize(v);
  if (!/^-?\d*(\.\d+)?$/.test(s)) return s;
  let neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  let [i = '0', f = ''] = s.split('.');
  if (i === '') i = '0';
  if (f.length > decimals) {
    // تقريب نصف للأعلى على مستوى النص
    const keep = f.slice(0, decimals);
    const next = Number(f[decimals]);
    let digits = (i + keep).split('').map(Number);
    if (next >= 5) {
      let k = digits.length - 1;
      while (k >= 0) {
        if (digits[k] === 9) { digits[k] = 0; k--; } else { digits[k]++; break; }
      }
      if (k < 0) digits = [1, ...digits];
    }
    const joined = digits.join('');
    i = joined.slice(0, joined.length - decimals) || '0';
    f = decimals ? joined.slice(joined.length - decimals) : '';
  } else {
    f = f.padEnd(decimals, '0');
  }
  i = i.replace(/^0+(?=\d)/, '');
  if (opts.trim) f = f.replace(/0+$/, '');
  if (opts.group !== false) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (/^[0,]*$/.test(i) && /^0*$/.test(f)) neg = false;
  return `${neg ? '-' : ''}${i}${f ? `.${f}` : ''}`;
}

export const fmtMoney = (v: N) => fmtDecimal(v, 3);
export const fmtQty = (v: N) => fmtDecimal(v, 3, { trim: true });
export const fmtPct = (v: N) => `${fmtDecimal(v, 2, { trim: true })}%`;
export const fmtInt = (v: N) => fmtDecimal(v, 0);
export const CUR = 'د.أ';
export const fmtJOD = (v: N) => `${fmtMoney(v)} ${CUR}`;

export const isNeg = (v: N) => normalize(v).startsWith('-') && !/^-0*(\.0*)?$/.test(normalize(v));
export const isZero = (v: N) => /^-?0*(\.0*)?$/.test(normalize(v));

const TZ = 'Asia/Amman';

function parts(d: Date, withTime: boolean) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return p as Record<string, string>;
}

function toDate(v: string | Date | null | undefined): Date | null {
  if (!v) return null;
  const d = v instanceof Date ? v : /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 29/11/2026 */
export function fmtDate(v: string | Date | null | undefined): string {
  const d = toDate(v);
  if (!d) return '—';
  const p = parts(d, false);
  return `${p.day}/${p.month}/${p.year}`;
}

/** 29/11/2026 14:05 */
export function fmtDateTime(v: string | Date | null | undefined): string {
  const d = toDate(v);
  if (!d) return '—';
  const p = parts(d, true);
  return `${p.day}/${p.month}/${p.year} ${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}

export function fmtTime(v: string | Date | null | undefined): string {
  const d = toDate(v);
  if (!d) return '—';
  const p = parts(d, true);
  return `${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}

/** تاريخ اليوم بتوقيت عمّان YYYY-MM-DD */
export function todayISO(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const p = parts(d, false);
  return `${p.year}-${p.month}-${p.day}`;
}

export function monthStartISO(): string {
  return `${todayISO().slice(0, 8)}01`;
}

/** 29/11 لمحور الرسم البياني */
export function fmtDayShort(v: string): string {
  const d = toDate(v);
  if (!d) return v;
  const p = parts(d, false);
  return `${p.day}/${p.month}`;
}
