import { q1 } from '../../common/db';
import { AppError, notFound } from '../../common/errors';
import { D, Decimal, r3 } from '../../common/money';

export interface ResolvedUnit {
  productId: string;
  productName: string;
  trackBatches: boolean;
  isActive: boolean;
  taxCategoryCode: string;
  taxRate: string;
  unitId: string;
  unitName: string;
  factor: Decimal;
}

/** يحدد الوحدة (أو الوحدة الأساسية إن لم تُحدد) ويحوّل الكمية لوحدات أساسية */
export async function resolveUnit(productId: string, unitId?: string | null): Promise<ResolvedUnit> {
  const r = await q1<any>(
    `SELECT p.id, p.name, p.track_batches, p.is_active, tc.code AS tax_code, tc.rate, u.id AS unit_id, u.name AS unit_name, u.factor
       FROM products p
       JOIN tax_categories tc ON tc.id = p.tax_category_id
       JOIN product_units u ON u.product_id = p.id AND (CASE WHEN $2::uuid IS NULL THEN u.is_base ELSE u.id = $2 END)
      WHERE p.id = $1`,
    [productId, unitId ?? null],
  );
  if (!r) throw unitId ? new AppError('UNIT_INVALID', 'الوحدة لا تخص هذا الصنف') : notFound('الصنف');
  return {
    productId: r.id, productName: r.name, trackBatches: r.track_batches, isActive: r.is_active,
    taxCategoryCode: r.tax_code, taxRate: r.rate, unitId: r.unit_id, unitName: r.unit_name, factor: D(r.factor),
  };
}

export const toBase = (qty: Decimal.Value, factor: Decimal) => r3(D(qty).mul(factor));
