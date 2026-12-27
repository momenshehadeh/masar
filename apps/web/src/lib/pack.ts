import { fmtQty } from './format';
import { divRound, estimateLine, milliToStr, toMilli } from './money';

/** يحوّل كمية بالحبة إلى كراتين كاملة + الباقي حبات */
export function toCartons(qty: string | number | null | undefined, factor: string | null | undefined): { full: string; rest: string } | null {
  const f = toMilli(factor);
  if (f <= 1000n) return null;
  const q = toMilli(qty);
  const neg = q < 0n;
  const a = neg ? -q : q;
  const full = a / f;
  return { full: `${neg && full ? '-' : ''}${full}`, rest: milliToStr(neg ? -(a % f) : a % f) };
}

/** «10 كرتونة + 5 حبة» */
export function cartonText(qty: string | number | null | undefined, factor: string | null | undefined, cartonUnit: string | null | undefined, baseUnit: string): string {
  const c = toCartons(qty, factor);
  if (!c) return '';
  const rest = toMilli(c.rest) !== 0n ? `${fmtQty(c.rest)} ${baseUnit}` : '';
  if (c.full === '0') return rest || `0 ${cartonUnit}`;
  return `${fmtQty(c.full)} ${cartonUnit}${rest ? ` + ${rest}` : ''}`;
}

export interface PackUnit { key: string; factor: string; isBase: boolean }
export const mulFactor = (price: string, factor: string) => milliToStr(divRound(toMilli(price) * toMilli(factor), 1000n));
export const divFactor = (price: string, factor: string) => (toMilli(factor) > 0n ? milliToStr(divRound(toMilli(price) * 1000n, toMilli(factor))) : '');
const trim = (s: string) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);

/** سعر الوحدة محسوب من سعر الحبة (أو العكس)، يعني ما كتبه المستخدم بسعر خاص */
const linked = (base: string, price: string, factor: string) =>
  price === '' || base === '' || toMilli(price) === toMilli(mulFactor(base, factor)) || toMilli(base) === toMilli(divFactor(price, factor));

/**
 * يكتب سعر وحدة ويحسب باقي الوحدات تلقائياً: سعر الحبة ← الكرتونة، وسعر الكرتونة ← الحبة.
 * الكرتونة التي لها سعر خاص (ليس حبة × العدد) لا تتغير.
 */
export function linkPrices(prices: Record<string, string>, units: PackUnit[], key: string, value: string): Record<string, string> {
  const base = units.find((u) => u.isBase);
  const edited = units.find((u) => u.key === key);
  const next = { ...prices, [key]: value };
  if (!base || !edited) return next;
  const oldBase = prices[base.key] ?? '';
  let newBase = value;
  if (!edited.isBase) {
    if (!linked(oldBase, prices[key] ?? '', edited.factor)) return next;
    newBase = value === '' ? '' : trim(divFactor(value, edited.factor));
    next[base.key] = newBase;
  }
  for (const u of units) {
    if (u.isBase || u.key === key || !linked(oldBase, prices[u.key] ?? '', u.factor)) continue;
    next[u.key] = newBase === '' ? '' : trim(mulFactor(newBase, u.factor));
  }
  return next;
}

/** السعر قبل الضريبة، والضريبة، والسعر الكامل */
export function priceParts(price: string, taxRate: string, pricesIncludeTax: boolean) {
  const e = estimateLine('1', price, '0', taxRate, pricesIncludeTax);
  return { net: milliToStr(e.net), tax: milliToStr(e.tax), total: milliToStr(e.total) };
}
