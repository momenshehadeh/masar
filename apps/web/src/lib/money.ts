/**
 * حساب تقديري للفاتورة على العميل بأعداد صحيحة (BigInt) لتجنب أخطاء float.
 * يطابق منطق الخادم (calcLine) لكن أرقام الخادم هي المعتمدة.
 */
const SCALE = 1000n; // 3 خانات

/** "5.5" → 5500n (بالفلس / الأجزاء من الألف) */
export function toMilli(v: string | number | null | undefined): bigint {
  if (v === null || v === undefined || v === '') return 0n;
  let s = typeof v === 'number' ? v.toFixed(3) : String(v).trim();
  if (!/^-?\d*(\.\d*)?$/.test(s) || s === '' || s === '-' || s === '.') return 0n;
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  const [i = '0', f = ''] = s.split('.');
  // تقريب الخانة الرابعة
  const f4 = (f + '0000').slice(0, 4);
  let n = BigInt(i || '0') * SCALE + BigInt(f4.slice(0, 3));
  if (Number(f4[3]) >= 5) n += 1n;
  return neg ? -n : n;
}

/** قسمة صحيحة مع تقريب نصف للأعلى (للقيم الموجبة والسالبة) */
export function divRound(a: bigint, b: bigint): bigint {
  const neg = (a < 0n) !== (b < 0n);
  const aa = a < 0n ? -a : a;
  const bb = b < 0n ? -b : b;
  const q = (aa * 2n + bb) / (bb * 2n);
  return neg ? -q : q;
}

export function milliToStr(n: bigint): string {
  const neg = n < 0n;
  const a = neg ? -n : n;
  const i = a / SCALE;
  const f = (a % SCALE).toString().padStart(3, '0');
  return `${neg ? '-' : ''}${i}.${f}`;
}

export interface LineEstimate { gross: bigint; discount: bigint; net: bigint; tax: bigint; total: bigint }

export function estimateLine(qty: string, unitPrice: string, discountPct: string, taxRate: string, pricesIncludeTax: boolean): LineEstimate {
  const q = toMilli(qty);
  const p = toMilli(unitPrice);
  const gross = divRound(q * p, SCALE);
  const d = toMilli(discountPct); // نسبة × 1000
  const discount = divRound(gross * d, 100n * SCALE);
  const after = gross - discount;
  const r = toMilli(taxRate); // نسبة × 1000
  if (pricesIncludeTax) {
    const total = after;
    const net = divRound(total * 100n * SCALE, 100n * SCALE + r);
    return { gross, discount, net, tax: total - net, total };
  }
  const net = after;
  const tax = divRound(net * r, 100n * SCALE);
  return { gross, discount, net, tax, total: net + tax };
}

export function sumEst(lines: LineEstimate[]): LineEstimate {
  return lines.reduce(
    (a, l) => ({ gross: a.gross + l.gross, discount: a.discount + l.discount, net: a.net + l.net, tax: a.tax + l.tax, total: a.total + l.total }),
    { gross: 0n, discount: 0n, net: 0n, tax: 0n, total: 0n },
  );
}

export function cmpMilli(a: string | number | null | undefined, b: string | number | null | undefined): number {
  const x = toMilli(a); const y = toMilli(b);
  return x === y ? 0 : x > y ? 1 : -1;
}
