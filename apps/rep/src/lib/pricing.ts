import { divRound, milliToStr, toMilli } from '@/lib/money';
import type { Bundle, Product, Unit } from './types';

type Index = Map<string, string>; // `${listId}|${unitId}` → price

const cache = new WeakMap<Bundle, Index>();
function index(b: Bundle): Index {
  let m = cache.get(b);
  if (!m) {
    m = new Map(b.priceLists.items.map((i) => [`${i.listId}|${i.unitId}`, i.price]));
    cache.set(b, m);
  }
  return m;
}

/**
 * نفس قاعدة الخادم (priceFor):
 * سعر الوحدة من قائمة العميل ← من القائمة الافتراضية ← سعر الوحدة الأساسية × المعامل (قائمة العميل ثم الافتراضية)
 */
export function priceFor(b: Bundle, listId: string | null, p: Product, u: Unit): string | null {
  const ix = index(b);
  const lists = [listId, b.priceLists.default].filter((x): x is string => !!x);
  for (const l of lists) { const v = ix.get(`${l}|${u.unitId}`); if (v != null) return v; }
  const base = p.units?.find((x) => x.isBase);
  if (!base) return null;
  for (const l of lists) {
    const v = ix.get(`${l}|${base.unitId}`);
    if (v != null) return milliToStr(divRound(toMilli(v) * toMilli(u.factor), 1000n));
  }
  return null;
}

export const baseQty = (qty: string, factor: string) => milliToStr(divRound(toMilli(qty) * toMilli(factor), 1000n));
