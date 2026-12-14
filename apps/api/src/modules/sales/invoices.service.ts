import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { ctx, q, q1 } from '../../common/db';
import { AppError, forbidden, notFound } from '../../common/errors';
import { calcLine, D, Decimal, r3, s3, s6, sum } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { zOccurredAt } from '../../common/offline';
import { zPos, zUuid } from '../../common/zod';
import { localDate, PostingService } from '../accounting/posting.service';
import { priceFor } from '../catalog/pricing';
import { StockService } from '../stock/stock.service';
import { resolveUnit, toBase } from '../stock/units';
import { checkGeofence, lockCustomer, repContext, tenant } from './common';
import { activePromotions, applyPromotions } from './promotions';

export const invoiceSchema = z.object({
  clientUuid: zUuid,
  customerId: zUuid,
  paymentType: z.enum(['cash', 'credit']),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  signatureData: z.string().max(200_000).nullable().optional(),
  stampPhotoUrl: z.string().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  orderId: zUuid.nullable().optional(),
  occurredAt: zOccurredAt,
  lines: z.array(z.object({
    productId: zUuid,
    unitId: zUuid.optional(),
    qty: zPos,
    discountPct: z.number().min(0).max(100).optional(),
  })).min(1).max(200),
});
export type InvoiceInput = z.infer<typeof invoiceSchema>;

@Injectable()
export class InvoicesService {
  constructor(private stock: StockService, private posting: PostingService) {}

  /**
   * إصدار فاتورة من سيارة المندوب (كاش فان).
   * idempotent: نفس clientUuid يعيد نفس الفاتورة (للمزامنة من تطبيق يعمل بدون إنترنت).
   * opts.issuedAt للاستيراد/البيانات التجريبية فقط.
   */
  async create(input: InvoiceInput, opts: { issuedAt?: Date } = {}) {
    const existing = await q1<{ id: string }>(`SELECT id FROM invoices WHERE client_uuid = $1`, [input.clientUuid]);
    if (existing) return this.get(existing.id);

    const t = await tenant();
    const customer = await lockCustomer(input.customerId);
    const { repId, vanId } = await repContext(customer);
    const geo = checkGeofence(t, customer, input.lat, input.lng);
    const rep = await q1<{ max_discount_pct: string }>(`SELECT max_discount_pct FROM users WHERE id = $1`, [repId]);

    const issuedAt = opts.issuedAt ?? new Date();

    // ---- الطلبية المسبقة (إن وُجدت) ----
    let order: { id: string; number: string } | null = null;
    if (input.orderId) {
      const o = await q1<any>(`SELECT id, number, customer_id, rep_id, status, fulfill_from FROM sales_orders WHERE id = $1 FOR UPDATE`, [input.orderId]);
      if (!o) throw notFound('الطلبية');
      if (o.fulfill_from !== 'van') throw new AppError('ORDER_WAREHOUSE', `الطلبية ${o.number} تُجهّز من المستودع`, 409);
      if (o.status === 'pending_approval') throw new AppError('ORDER_NOT_APPROVED', `الطلبية ${o.number} بانتظار موافقة المدير`, 409);
      if (o.customer_id !== customer.id || o.rep_id !== repId) throw new AppError('ORDER_MISMATCH', 'الطلبية لا تخص هذا العميل');
      if (o.status !== 'open') throw new AppError('ORDER_CLOSED', `الطلبية ${o.number} ${o.status === 'fulfilled' ? 'منفذة' : 'ملغاة'}`, 409);
      order = o;
    }

    // ---- تسعير وحساب الأسطر (خصم المندوب + خصم العرض) ----
    const units = [];
    for (const l of input.lines) {
      const u = await resolveUnit(l.productId, l.unitId);
      if (!u.isActive) throw new AppError('PRODUCT_INACTIVE', `الصنف ${u.productName} موقوف`);
      const discountPct = l.discountPct ?? 0;
      if (D(discountPct).gt(rep!.max_discount_pct)) {
        throw new AppError('DISCOUNT_NOT_ALLOWED', `الخصم ${discountPct}% على ${u.productName} أعلى من صلاحيتك (${rep!.max_discount_pct}%)`, 403);
      }
      const cat = await q1<{ category: string | null }>(`SELECT category FROM products WHERE id = $1`, [u.productId]);
      units.push({ u, l, baseQty: toBase(l.qty, u.factor), category: cat!.category });
    }
    const promos = applyPromotions(await activePromotions(localDate(issuedAt)), units.map((x) => ({ productId: x.u.productId, category: x.category, baseQty: x.baseQty })));
    const lines: any[] = [];
    for (const [i, x] of units.entries()) {
      const pr = promos.lines[i];
      const discountPct = Decimal.min(100, D(x.l.discountPct ?? 0).add(pr.promoPct)).toNumber();
      const unitPrice = await priceFor(customer.price_list_id, x.u.productId, x.u.unitId, x.u.factor, x.u.productName);
      const c = calcLine({ qty: x.l.qty, unitPrice, discountPct, taxRate: x.u.taxRate, pricesIncludeTax: t.prices_include_tax });
      lines.push({ lineNo: i + 1, u: x.u, qty: x.l.qty, baseQty: x.baseQty, unitPrice, discountPct, promoPct: pr.promoPct.toNumber(), promotionId: pr.promotionId, isBonus: false, ...c });
    }
    // ---- البونص: بضاعة مجانية من السيارة، بحدود المتوفر ----
    if (promos.bonuses.length) {
      const used = new Map<string, Decimal>();
      for (const l of lines) used.set(l.u.productId, (used.get(l.u.productId) ?? new Decimal(0)).add(l.baseQty));
      for (const b of promos.bonuses) {
        const u = await resolveUnit(b.productId);
        if (!u.isActive) continue;
        const have = await q1<{ q: string }>(`SELECT coalesce(sum(qty), 0) AS q FROM stock_balances WHERE warehouse_id = $1 AND product_id = $2`, [vanId, b.productId]);
        const free = D(have!.q).sub(used.get(b.productId) ?? 0);
        const qty = Decimal.min(b.baseQty, free);
        if (qty.lte(0)) continue;
        used.set(b.productId, (used.get(b.productId) ?? new Decimal(0)).add(qty));
        let unitPrice = new Decimal(0);
        try { unitPrice = await priceFor(customer.price_list_id, u.productId, u.unitId, u.factor, u.productName); } catch { /* بونص بدون سعر */ }
        const c = calcLine({ qty, unitPrice, discountPct: 100, taxRate: u.taxRate, pricesIncludeTax: t.prices_include_tax });
        lines.push({ lineNo: lines.length + 1, u, qty: s3(qty), baseQty: qty, unitPrice, discountPct: 100, promoPct: 100, promotionId: b.promotionId, isBonus: true, ...c });
      }
    }
    const totals = {
      gross: sum(lines, (l) => l.gross), discount: sum(lines, (l) => l.discount), net: sum(lines, (l) => l.net),
      tax: sum(lines, (l) => l.tax), total: sum(lines, (l) => l.total),
    };

    // ---- الائتمان ----
    if (input.paymentType === 'credit') {
      const limit = D(customer.credit_limit);
      if (limit.isZero()) throw new AppError('CREDIT_NOT_ALLOWED', `العميل ${customer.name} نقدي فقط`, 403);
      const balance = await this.posting.balance('AR', { customerId: customer.id });
      if (balance.add(totals.total).gt(limit)) {
        throw new AppError('CREDIT_LIMIT', `تجاوز الحد الائتماني: الرصيد ${balance.toFixed(3)} + الفاتورة ${totals.total.toFixed(3)} > الحد ${limit.toFixed(3)}`, 403, {
          balance: balance.toFixed(3), limit: limit.toFixed(3), available: Decimal.max(limit.sub(balance), 0).toFixed(3),
        });
      }
    }

    const dueDate = new Date(issuedAt.getTime() + (input.paymentType === 'credit' ? customer.payment_terms_days : 0) * 86400000);
    const invoiceId = randomUUID();

    // ---- المخزون والتكلفة أولاً (بترتيب ثابت للأصناف)، لأن الفاتورة لا تُعدّل بعد إدراجها ----
    const doc = { type: 'invoice', id: invoiceId };
    const costByLine = new Map<number, { unitCost: Decimal; cost: Decimal }>();
    for (const l of [...lines].sort((a, b) => a.u.productId.localeCompare(b.u.productId))) {
      const unitCost = await this.stock.costOut(l.u.productId, l.baseQty);
      await this.stock.removeFEFO(vanId, l.u.productId, l.baseQty, unitCost, doc, { productName: l.u.productName });
      costByLine.set(l.lineNo, { unitCost, cost: r3(unitCost.mul(l.baseQty)) });
    }
    const costTotal = sum([...costByLine.values()], (c) => c.cost);

    const number = await nextNumber(SEQ.invoice);
    await q(
      `INSERT INTO invoices(id, tenant_id, number, client_uuid, customer_id, customer_name, customer_tax_number, rep_id, warehouse_id, payment_type,
                            prices_include_tax, issued_at, due_date, gross_total, discount_total, net_total, tax_total, total, cost_total,
                            lat, lng, distance_m, outside_geofence, signature_data, stamp_photo_url, notes)
       VALUES ($1, app_tenant_id(), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
      [invoiceId, number, input.clientUuid, customer.id, customer.name, customer.tax_number, repId, vanId, input.paymentType, t.prices_include_tax,
        issuedAt, dueDate.toISOString().slice(0, 10), s3(totals.gross), s3(totals.discount), s3(totals.net), s3(totals.tax), s3(totals.total), s3(costTotal),
        input.lat ?? null, input.lng ?? null, geo.distance, geo.outside, input.signatureData ?? null, input.stampPhotoUrl ?? null, input.notes ?? null],
    );
    const inv = { id: invoiceId };
    for (const l of lines) {
      const c = costByLine.get(l.lineNo)!;
      await q(
        `INSERT INTO invoice_lines(tenant_id, invoice_id, line_no, product_id, product_name, unit_id, unit_name, qty, base_qty, unit_price, gross,
                                   discount_pct, discount_amount, net, tax_category_code, tax_rate, tax_amount, total, unit_cost, cost_amount,
                                   promotion_id, promo_discount_pct, is_bonus)
         VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
        [inv.id, l.lineNo, l.u.productId, l.u.productName, l.u.unitId, l.u.unitName, l.qty, s3(l.baseQty), s3(l.unitPrice), s3(l.gross),
          l.discountPct, s3(l.discount), s3(l.net), l.u.taxCategoryCode, l.u.taxRate, s3(l.tax), s3(l.total), s6(c.unitCost), s3(c.cost), l.promotionId, l.promoPct, l.isBonus],
      );
    }

    // ---- القيد ----
    await this.posting.post({
      date: issuedAt, description: `فاتورة مبيعات ${number} — ${customer.name}`, sourceType: 'invoice', sourceId: inv.id,
      lines: [
        input.paymentType === 'cash'
          ? { account: 'CASH_REPS', debit: totals.total, repId }
          : { account: 'AR', debit: totals.total, customerId: customer.id, repId },
        { account: 'SALES', credit: totals.net, customerId: customer.id, repId },
        { account: 'GST_OUTPUT', credit: totals.tax },
        { account: 'COGS', debit: costTotal, repId },
        { account: 'INVENTORY', credit: costTotal, warehouseId: vanId },
      ],
    });

    await q(
      `INSERT INTO visits(tenant_id, rep_id, customer_id, outcome, lat, lng, distance_m, ref_id, visited_at) VALUES (app_tenant_id(), $1, $2, 'sale', $3, $4, $5, $6, $7)`,
      [repId, customer.id, input.lat ?? null, input.lng ?? null, geo.distance, inv.id, issuedAt],
    );
    if (order) {
      await q(`UPDATE sales_orders SET status = 'fulfilled', invoice_id = $2, closed_at = now(), closed_by = $3 WHERE id = $1`, [order.id, inv.id, repId]);
    }
    await audit('create', 'invoice', inv.id, { number, total: s3(totals.total), outsideGeofence: geo.outside });
    return this.get(inv.id);
  }

  async get(id: string) {
    const inv = await q1<any>(
      `SELECT i.*, u.full_name AS rep_name, w.name AS warehouse_name, w.vehicle_plate, c.code AS customer_code, c.phone AS customer_phone, c.address AS customer_address,
              coalesce((SELECT sum(amount) FROM payment_allocations pa WHERE pa.invoice_id = i.id), 0) AS paid,
              cb.full_name AS created_by_name, xb.full_name AS cancelled_by_name,
              (SELECT number FROM invoices o WHERE o.id = i.replaces_invoice_id) AS replaces_number,
              (SELECT number FROM invoices o WHERE o.id = i.replaced_by_invoice_id) AS replaced_by_number,
              (SELECT credit_note_number FROM returns r WHERE r.id = i.cancel_return_id) AS cancel_credit_note
         FROM invoices i JOIN users u ON u.id = i.rep_id JOIN warehouses w ON w.id = i.warehouse_id JOIN customers c ON c.id = i.customer_id
         LEFT JOIN users cb ON cb.id = i.created_by LEFT JOIN users xb ON xb.id = i.cancelled_by
        WHERE i.id = $1`,
      [id],
    );
    if (!inv) throw notFound('الفاتورة');
    if (ctx().role === 'rep' && inv.rep_id !== ctx().userId) throw forbidden();
    inv.lines = await q(`SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no`, [id]);
    inv.seller = await q1(`SELECT name, tax_number, commercial_reg, address, phone FROM tenants WHERE id = app_tenant_id()`);
    inv.outstanding = inv.payment_type === 'credit' ? s3(D(inv.total).sub(inv.paid)) : '0.000';
    if (ctx().role === 'rep') {
      // التكلفة والربح لا تظهر للمندوب
      delete inv.cost_total;
      for (const l of inv.lines) { delete l.unit_cost; delete l.cost_amount; }
    }
    return inv;
  }

  async list(f: { from?: string; to?: string; customerId?: string; repId?: string; paymentType?: string; search?: string; limit?: number; offset?: number }) {
    const c = ctx();
    const repId = c.role === 'rep' ? c.userId : f.repId ?? null;
    return q(
      `SELECT i.id, i.number, i.issued_at, i.customer_id, i.customer_name, i.payment_type, i.net_total, i.tax_total, i.total,
              CASE WHEN $9 = 'rep' THEN NULL ELSE i.cost_total END AS cost_total,
              i.einvoice_status, i.outside_geofence, i.source, i.cancelled_at, i.replaced_by_invoice_id, u.full_name AS rep_name,
              coalesce((SELECT sum(amount) FROM payment_allocations pa WHERE pa.invoice_id = i.id), 0) AS paid
         FROM invoices i JOIN users u ON u.id = i.rep_id
        WHERE ($1::date IS NULL OR i.issued_at >= $1::date) AND ($2::date IS NULL OR i.issued_at < $2::date + 1)
          AND ($3::uuid IS NULL OR i.customer_id = $3) AND ($4::uuid IS NULL OR i.rep_id = $4)
          AND ($5::text IS NULL OR i.payment_type = $5)
          AND ($6::text IS NULL OR i.number ILIKE '%' || $6 || '%' OR i.customer_name ILIKE '%' || $6 || '%')
        ORDER BY i.issued_at DESC, i.number DESC LIMIT $7 OFFSET $8`,
      [f.from ?? null, f.to ?? null, f.customerId ?? null, repId, f.paymentType ?? null, f.search || null, Math.min(f.limit ?? 100, 500), f.offset ?? 0, c.role],
    );
  }
}
