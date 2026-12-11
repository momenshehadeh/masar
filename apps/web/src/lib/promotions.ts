import { milliToStr, toMilli } from './money';

/** عرض كما يصل في حزمة المندوب */
export interface Promo {
  id: string; name: string; kind: 'discount' | 'bonus'; product_id: string | null; category: string | null; min_qty: string;
  discount_pct: string | null; bonus_product_id: string | null; bonus_qty: string | null; starts_on: string; ends_on: string;
}
export interface PromoLine { productId: string; category: string | null; baseQty: string }
export interface PromoOut {
  lines: Array<{ promoPct: string; promo: Promo | null }>;
  bonuses: Array<{ promo: Promo; productId: string; baseQty: string; forLine: number }>;
}

const active = (p: Promo, day: string) => p.starts_on <= day && p.ends_on >= day;
const matches = (p: Promo, l: PromoLine) =>
  (p.product_id ? p.product_id === l.productId : p.category ? p.category === l.category : true) && toMilli(l.baseQty) >= toMilli(p.min_qty);

/** نفس قاعدة الخادم (apps/api/src/modules/sales/promotions.ts): أعلى خصم ينطبق، وكل min_qty تعطي bonus_qty */
export function applyPromotions(promos: Promo[], lines: PromoLine[], day: string): PromoOut {
  const live = promos.filter((p) => active(p, day));
  const out: PromoOut = { lines: [], bonuses: [] };
  lines.forEach((l, i) => {
    let best: Promo | null = null;
    for (const p of live) {
      if (p.kind !== 'discount' || !matches(p, l)) continue;
      if (!best || toMilli(p.discount_pct) > toMilli(best.discount_pct)) best = p;
    }
    out.lines.push({ promoPct: best?.discount_pct ?? '0', promo: best });
    for (const p of live) {
      if (p.kind !== 'bonus' || !matches(p, l)) continue;
      const times = toMilli(l.baseQty) / toMilli(p.min_qty); // قسمة صحيحة = floor
      if (times <= 0n) continue;
      out.bonuses.push({ promo: p, productId: p.bonus_product_id ?? l.productId, baseQty: milliToStr(times * toMilli(p.bonus_qty)), forLine: i });
    }
  });
  return out;
}

/** نص العرض للعرض على الشاشة */
export function promoLabel(p: Pick<Promo, 'kind' | 'min_qty' | 'discount_pct' | 'bonus_qty'>, unit = '', bonusName = ''): string {
  const min = Number(p.min_qty);
  if (p.kind === 'discount') return `خصم ${Number(p.discount_pct)}%${min > 0 ? ` عند شراء ${min} ${unit} فأكثر` : ''}`;
  return `كل ${min} ${unit} = ${Number(p.bonus_qty)} ${bonusName || unit} مجاناً`;
}

