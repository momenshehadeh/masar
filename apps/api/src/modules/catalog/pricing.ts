import { q1 } from '../../common/db';
import { AppError } from '../../common/errors';
import { D, Decimal, r3 } from '../../common/money';

/**
 * سعر وحدة لعميل:
 * 1) قائمة أسعار العميل لنفس الوحدة
 * 2) القائمة الافتراضية لنفس الوحدة
 * 3) سعر الوحدة الأساسية × معامل التحويل (من قائمة العميل ثم الافتراضية)
 */
export async function priceFor(customerPriceListId: string | null, productId: string, unitId: string, factor: Decimal, productName: string): Promise<Decimal> {
  const r = await q1<{ price: string }>(
    `WITH lists AS (
       SELECT id, 1 AS pri FROM price_lists WHERE id = $1
       UNION ALL SELECT id, 2 FROM price_lists WHERE is_default
     )
     SELECT price FROM (
       SELECT pli.price, l.pri, 0 AS fallback FROM price_list_items pli JOIN lists l ON l.id = pli.price_list_id WHERE pli.unit_id = $3
       UNION ALL
       SELECT round(pli.price * $4::numeric, 3), l.pri, 1 FROM price_list_items pli JOIN lists l ON l.id = pli.price_list_id
         JOIN product_units u ON u.id = pli.unit_id AND u.is_base WHERE pli.product_id = $2
     ) x ORDER BY fallback, pri LIMIT 1`,
    [customerPriceListId, productId, unitId, factor.toString()],
  );
  if (!r) throw new AppError('NO_PRICE', `لا يوجد سعر معرّف للصنف ${productName}`);
  return r3(D(r.price));
}
