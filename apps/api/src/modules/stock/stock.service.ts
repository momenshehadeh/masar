import { Injectable } from '@nestjs/common';
import { ctx, q, q1 } from '../../common/db';
import { AppError, notFound } from '../../common/errors';
import { D, Decimal, Num, r3, r6, s3, s6 } from '../../common/money';

export interface DocRef { type: string; id: string }
export interface Allocation { batchId: string | null; qty: Decimal }
export interface Warehouse { id: string; type: 'main' | 'branch' | 'van' | 'damaged'; name: string; rep_id: string | null; is_active: boolean }

/**
 * المخزون:
 * - الأرصدة لكل (مستودع، صنف، دفعة) ولا يمكن أن تكون سالبة (قيد في قاعدة البيانات).
 * - الصرف بطريقة FEFO: الأقرب انتهاءً يخرج أولاً.
 * - التكلفة بالمتوسط المرجّح على مستوى الشركة لكل المستودعات المقيّمة (كل الأنواع عدا التوالف).
 */
@Injectable()
export class StockService {
  async warehouse(id: string): Promise<Warehouse> {
    const w = await q1<Warehouse>(`SELECT id, type, name, rep_id, is_active FROM warehouses WHERE id = $1`, [id]);
    if (!w) throw notFound('المستودع');
    if (!w.is_active) throw new AppError('WAREHOUSE_INACTIVE', `المستودع ${w.name} غير فعّال`);
    return w;
  }

  async damagedWarehouse(): Promise<Warehouse> {
    const w = await q1<Warehouse>(`SELECT id, type, name, rep_id, is_active FROM warehouses WHERE type = 'damaged' AND is_active ORDER BY code LIMIT 1`);
    if (!w) throw new AppError('NO_DAMAGED_WAREHOUSE', 'لا يوجد مستودع توالف معرّف');
    return w;
  }

  static valued(w: Warehouse) {
    return w.type !== 'damaged';
  }

  /** يقفل سطر التكلفة للصنف (ينشئه إن لم يوجد) */
  async lockCost(productId: string): Promise<{ avg: Decimal; qty: Decimal }> {
    await q(`INSERT INTO product_costs(product_id, tenant_id) VALUES ($1, app_tenant_id()) ON CONFLICT DO NOTHING`, [productId]);
    const r = await q1<{ avg_cost: string; valued_qty: string }>(`SELECT avg_cost, valued_qty FROM product_costs WHERE product_id = $1 FOR UPDATE`, [productId]);
    return { avg: D(r!.avg_cost), qty: D(r!.valued_qty) };
  }

  /** دخول كمية مقيّمة بتكلفة معينة → يعيد حساب المتوسط المرجّح */
  async costIn(productId: string, qty: Decimal, unitCost: Num) {
    const c = await this.lockCost(productId);
    const newQty = c.qty.add(qty);
    const newAvg = newQty.isZero() ? D(unitCost) : r6(c.avg.mul(c.qty).add(D(unitCost).mul(qty)).div(newQty));
    await q(`UPDATE product_costs SET avg_cost = $2, valued_qty = $3 WHERE product_id = $1`, [productId, s6(newAvg), s3(newQty)]);
  }

  /** خروج كمية مقيّمة → يعيد تكلفة الوحدة الحالية (المتوسط) */
  async costOut(productId: string, qty: Decimal): Promise<Decimal> {
    const c = await this.lockCost(productId);
    // الأرصدة الفعلية محمية بقيد qty >= 0؛ هنا نحمي العدّاد المقيّم بنفس المنطق
    const newQty = Decimal.max(c.qty.sub(qty), 0);
    await q(`UPDATE product_costs SET valued_qty = $2 WHERE product_id = $1`, [productId, s3(newQty)]);
    return c.avg;
  }

  async currentAvgCost(productId: string): Promise<Decimal> {
    const r = await q1<{ avg_cost: string }>(`SELECT avg_cost FROM product_costs WHERE product_id = $1`, [productId]);
    return D(r?.avg_cost ?? 0);
  }

  /** إضافة كمية لرصيد مستودع/دفعة + حركة */
  async add(warehouseId: string, productId: string, batchId: string | null, qty: Decimal, unitCost: Num, doc: DocRef) {
    if (!qty.gt(0)) return;
    await q(
      `INSERT INTO stock_balances(tenant_id, warehouse_id, product_id, batch_id, qty) VALUES (app_tenant_id(), $1, $2, $3, $4)
       ON CONFLICT (warehouse_id, product_id, batch_id) DO UPDATE SET qty = stock_balances.qty + EXCLUDED.qty`,
      [warehouseId, productId, batchId, s3(qty)],
    );
    await this.movement(warehouseId, productId, batchId, qty, unitCost, doc);
  }

  /** صرف كمية من مستودع بطريقة FEFO؛ يرفض إن لم تكفِ الكمية */
  async removeFEFO(warehouseId: string, productId: string, qty: Decimal, unitCost: Num, doc: DocRef, opts: { batchId?: string | null; productName?: string } = {}): Promise<Allocation[]> {
    const rows = await q<{ id: string; batch_id: string | null; qty: string }>(
      `SELECT sb.id, sb.batch_id, sb.qty
         FROM stock_balances sb LEFT JOIN batches b ON b.id = sb.batch_id
        WHERE sb.warehouse_id = $1 AND sb.product_id = $2 AND sb.qty > 0
          AND ($3::boolean = false OR sb.batch_id IS NOT DISTINCT FROM $4::uuid)
        ORDER BY b.expiry_date ASC NULLS LAST, b.batch_no ASC NULLS LAST
        FOR UPDATE OF sb`,
      [warehouseId, productId, opts.batchId !== undefined, opts.batchId ?? null],
    );
    const available = rows.reduce((a, r) => a.add(r.qty), D(0));
    if (available.lt(qty)) {
      throw new AppError('STOCK_INSUFFICIENT', `الكمية غير كافية${opts.productName ? ` من ${opts.productName}` : ''}: المتوفر ${available.toFixed(3)} والمطلوب ${qty.toFixed(3)}`, 409, {
        productId, available: available.toFixed(3), requested: qty.toFixed(3),
      });
    }
    let remaining = qty;
    const out: Allocation[] = [];
    for (const r of rows) {
      if (remaining.isZero()) break;
      const take = Decimal.min(remaining, r.qty);
      await q(`UPDATE stock_balances SET qty = qty - $2 WHERE id = $1`, [r.id, s3(take)]);
      await this.movement(warehouseId, productId, r.batch_id, take.neg(), unitCost, doc);
      out.push({ batchId: r.batch_id, qty: take });
      remaining = remaining.sub(take);
    }
    return out;
  }

  /**
   * تحويل بين مستودعين مع الحفاظ على الدفعات.
   * إذا خرجت البضاعة من مستودع مقيّم إلى مستودع التوالف تُعاد تكلفتها لتسجيلها خسارة.
   */
  async transfer(from: Warehouse, to: Warehouse, productId: string, qty: Decimal, doc: DocRef, productName?: string): Promise<{ cost: Decimal }> {
    if (from.id === to.id) throw new AppError('SAME_WAREHOUSE', 'لا يمكن التحويل لنفس المستودع');
    const fromValued = StockService.valued(from);
    const toValued = StockService.valued(to);
    let unitCost = await this.currentAvgCost(productId);
    if (fromValued && !toValued) unitCost = await this.costOut(productId, qty);
    if (!fromValued && toValued) throw new AppError('DAMAGED_TO_SELLABLE', 'لا يمكن إعادة البضاعة التالفة إلى مستودع بيع');
    const allocs = await this.removeFEFO(from.id, productId, qty, unitCost, doc, { productName });
    for (const a of allocs) await this.add(to.id, productId, a.batchId, a.qty, unitCost, doc);
    return { cost: fromValued && !toValued ? r3(unitCost.mul(qty)) : D(0) };
  }

  private async movement(warehouseId: string, productId: string, batchId: string | null, qty: Decimal, unitCost: Num, doc: DocRef) {
    await q(
      // app.doc_time: لاستيراد بيانات تاريخية فقط؛ في التشغيل العادي وقت الحركة = الآن
      `INSERT INTO stock_movements(tenant_id, warehouse_id, product_id, batch_id, qty, unit_cost, doc_type, doc_id, created_by, created_at)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, coalesce(nullif(current_setting('app.doc_time', true), '')::timestamptz, now()))`,
      [warehouseId, productId, batchId, s3(qty), s6(unitCost), doc.type, doc.id, ctx().userId],
    );
  }

  async upsertBatch(productId: string, batchNo: string, expiryDate?: string | null, productionDate?: string | null): Promise<string> {
    const r = await q1<{ id: string }>(
      `INSERT INTO batches(tenant_id, product_id, batch_no, expiry_date, production_date) VALUES (app_tenant_id(), $1, $2, $3, $4)
       ON CONFLICT (product_id, batch_no) DO UPDATE SET expiry_date = coalesce(batches.expiry_date, EXCLUDED.expiry_date),
                                                          production_date = coalesce(batches.production_date, EXCLUDED.production_date)
       RETURNING id`,
      [productId, batchNo, expiryDate ?? null, productionDate ?? null],
    );
    return r!.id;
  }
}
