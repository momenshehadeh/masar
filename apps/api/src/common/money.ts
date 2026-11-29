import Decimal from 'decimal.js';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type Num = Decimal.Value;
export const D = (v: Num | null | undefined) => new Decimal(v ?? 0);
/** تقريب إلى فلس (3 خانات) */
export const r3 = (v: Num) => D(v).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
/** تقريب تكلفة الوحدة (6 خانات) */
export const r6 = (v: Num) => D(v).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
export const s3 = (v: Num) => r3(v).toFixed(3);
export const s6 = (v: Num) => r6(v).toFixed(6);
export { Decimal };

export interface LineTaxInput {
  qty: Num;
  unitPrice: Num;
  discountPct?: Num;
  taxRate: Num;
  pricesIncludeTax: boolean;
}

export interface LineTaxResult {
  gross: Decimal;
  discount: Decimal;
  net: Decimal;
  tax: Decimal;
  total: Decimal;
}

/**
 * احتساب سطر الفاتورة:
 *   الإجمالي = الكمية × السعر (مقرب لفلس)
 *   الخصم   = الإجمالي × النسبة (مقرب لفلس)
 *   إن كانت الأسعار غير شاملة: الضريبة = الصافي × النسبة، المجموع = الصافي + الضريبة
 *   إن كانت شاملة: المجموع = الإجمالي − الخصم، الصافي = المجموع ÷ (1 + النسبة)، الضريبة = المجموع − الصافي
 */
export function calcLine(i: LineTaxInput): LineTaxResult {
  const gross = r3(D(i.qty).mul(i.unitPrice));
  const discount = r3(gross.mul(D(i.discountPct ?? 0)).div(100));
  const afterDiscount = gross.sub(discount);
  const rate = D(i.taxRate).div(100);
  if (i.pricesIncludeTax) {
    const total = afterDiscount;
    const net = r3(total.div(rate.add(1)));
    return { gross, discount, net, tax: total.sub(net), total };
  }
  const net = afterDiscount;
  const tax = r3(net.mul(rate));
  return { gross, discount, net, tax, total: net.add(tax) };
}

export function sum<T>(items: T[], f: (x: T) => Decimal): Decimal {
  return items.reduce((a, x) => a.add(f(x)), new Decimal(0));
}
