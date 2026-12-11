import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { ctx, q, q1 } from '../../common/db';
import { AppError, forbidden, notFound } from '../../common/errors';
import { calcLine, D, Decimal, r3, s3, s6, sum } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { zOccurredAt } from '../../common/offline';
import { zPos, zUuid } from '../../common/zod';
import { PostingService } from '../accounting/posting.service';
import { priceFor } from '../catalog/pricing';
import { StockService } from '../stock/stock.service';
import { resolveUnit, toBase } from '../stock/units';
import { checkGeofence, lockCustomer, repContext, tenant } from './common';

export const RETURN_REASONS = {
  return: ['wrong_order', 'overstock', 'slow_moving', 'customer_closed', 'price_issue', 'other'],
  damage: ['expired', 'broken', 'swollen', 'bad_storage', 'manufacturing_defect', 'other'],
} as const;

export const returnSchema = z.object({
  clientUuid: zUuid,
  kind: z.enum(['return', 'damage']),
  customerId: zUuid,
  originalInvoiceId: zUuid.nullable().optional(),
  refundMethod: z.enum(['credit', 'cash']).default('credit'),
  reason: z.string().max(300).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  occurredAt: zOccurredAt,
  lines: z.array(z.object({
    productId: zUuid,
    unitId: zUuid.optional(),
    qty: zPos,
    reasonCode: z.string().min(1),
    photoUrl: z.string().nullable().optional(),
    batchId: zUuid.nullable().optional(),
  })).min(1).max(100),
});
export type ReturnInput = z.infer<typeof returnSchema>;

/**
 * المرتجعات (بضاعة صالحة ترجع للسيارة) والتوالف (تذهب لمستودع التوالف).
 * المندوب يسجّل → المشرف يعتمد أو يرفض. لا أثر مخزني أو محاسبي قبل الاعتماد.
 * المرتجع تحت حد معيّن يُعتمد تلقائياً؛ التالف يحتاج اعتماداً دائماً وصورة لكل سطر.
 */
@Injectable()
export class ReturnsService {
  constructor(private stock: StockService, private posting: PostingService) {}

  async create(input: ReturnInput, opts: { createdAt?: Date } = {}) {
    const existing = await q1<{ id: string }>(`SELECT id FROM returns WHERE client_uuid = $1`, [input.clientUuid]);
    if (existing) return this.get(existing.id);

    const t = await tenant();
    const customer = await lockCustomer(input.customerId);
    const { repId, vanId } = await repContext(customer);
    checkGeofence(t, customer, input.lat, input.lng);

    let original: any = null;
    if (input.originalInvoiceId) {
      original = await q1(`SELECT id, customer_id, prices_include_tax FROM invoices WHERE id = $1`, [input.originalInvoiceId]);
      if (!original || original.customer_id !== customer.id) throw new AppError('INVOICE_MISMATCH', 'الفاتورة الأصلية لا تخص هذا العميل');
    }
    const includeTax = original ? original.prices_include_tax : t.prices_include_tax;

    const lines: any[] = [];
    for (const [i, l] of input.lines.entries()) {
      if (!(RETURN_REASONS[input.kind] as readonly string[]).includes(l.reasonCode)) throw new AppError('REASON_INVALID', `سبب غير معروف: ${l.reasonCode}`);
      if (input.kind === 'damage' && !l.photoUrl) throw new AppError('PHOTO_REQUIRED', 'صورة التالف إلزامية لكل صنف');
      const u = await resolveUnit(l.productId, l.unitId);
      const baseQty = toBase(l.qty, u.factor);
      let unitPrice: Decimal; let discountPct: Decimal.Value = 0; let taxRate: string = u.taxRate; let taxCode = u.taxCategoryCode; let unitCost: Decimal;
      if (original) {
        const ol = await q1<any>(
          `SELECT unit_price, discount_pct, tax_rate, tax_category_code, unit_cost FROM invoice_lines
            WHERE invoice_id = $1 AND product_id = $2 AND unit_id = $3 ORDER BY is_bonus, line_no LIMIT 1`,
          [original.id, u.productId, u.unitId],
        );
        if (!ol) throw new AppError('NOT_IN_INVOICE', `الصنف ${u.productName} بهذه الوحدة غير موجود في الفاتورة الأصلية`);
        const already = await q1<{ b: string }>(
          `SELECT coalesce(sum(rl.base_qty), 0) AS b FROM return_lines rl JOIN returns r ON r.id = rl.return_id
            WHERE r.original_invoice_id = $1 AND rl.product_id = $2 AND r.status <> 'rejected'`,
          [original.id, u.productId],
        );
        const soldBase = await q1<{ b: string }>(`SELECT sum(base_qty) AS b FROM invoice_lines WHERE invoice_id = $1 AND product_id = $2`, [original.id, u.productId]);
        if (D(already!.b).add(baseQty).gt(soldBase!.b)) {
          throw new AppError('RETURN_EXCEEDS_SOLD', `الكمية المرتجعة من ${u.productName} أكبر من المباعة في الفاتورة`, 409);
        }
        unitPrice = D(ol.unit_price); discountPct = ol.discount_pct; taxRate = ol.tax_rate; taxCode = ol.tax_category_code; unitCost = D(ol.unit_cost);
      } else {
        unitPrice = await priceFor(customer.price_list_id, u.productId, u.unitId, u.factor, u.productName);
        unitCost = await this.stock.currentAvgCost(u.productId);
      }
      const c = calcLine({ qty: l.qty, unitPrice, discountPct, taxRate, pricesIncludeTax: includeTax });
      lines.push({ lineNo: i + 1, u, l, baseQty, unitPrice, taxRate, taxCode, unitCost, cost: r3(unitCost.mul(baseQty)), ...c });
    }
    const net = sum(lines, (l) => l.net); const tax = sum(lines, (l) => l.tax); const total = sum(lines, (l) => l.total);
    const costTotal = sum(lines, (l) => l.cost);

    const number = await nextNumber(SEQ.return);
    const r = await q1<{ id: string }>(
      `INSERT INTO returns(tenant_id, number, client_uuid, kind, customer_id, customer_name, customer_tax_number, rep_id, warehouse_id,
                           original_invoice_id, refund_method, reason, notes, prices_include_tax, net_total, tax_total, total, cost_total, created_at)
       VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, coalesce($18::timestamptz, now())) RETURNING id`,
      [number, input.clientUuid, input.kind, customer.id, customer.name, customer.tax_number, repId, vanId, original?.id ?? null,
        input.refundMethod, input.reason ?? null, input.notes ?? null, includeTax, s3(net), s3(tax), s3(total), s3(costTotal), opts.createdAt ?? null],
    );
    for (const l of lines) {
      await q(
        `INSERT INTO return_lines(tenant_id, return_id, line_no, product_id, product_name, unit_id, unit_name, qty, base_qty, unit_price, net,
                                  tax_category_code, tax_rate, tax_amount, total, reason_code, photo_url, batch_id, unit_cost)
         VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [r!.id, l.lineNo, l.u.productId, l.u.productName, l.u.unitId, l.u.unitName, l.l.qty, s3(l.baseQty), s3(l.unitPrice), s3(l.net),
          l.taxCode, l.taxRate, s3(l.tax), s3(l.total), l.l.reasonCode, l.l.photoUrl ?? null, l.l.batchId ?? null, s6(l.unitCost)],
      );
    }
    await q(
      `INSERT INTO visits(tenant_id, rep_id, customer_id, outcome, lat, lng, ref_id, visited_at) VALUES (app_tenant_id(), $1, $2, 'return', $3, $4, $5, coalesce($6::timestamptz, now()))`,
      [repId, customer.id, input.lat ?? null, input.lng ?? null, r!.id, opts.createdAt ?? null],
    );
    await audit('create', 'return', r!.id, { number, kind: input.kind, total: s3(total) });

    if (input.kind === 'return' && total.lte(t.return_auto_approve_limit)) {
      await this.decide(r!.id, 'approve', 'اعتماد تلقائي ضمن الحد المسموح', { system: true, at: opts.createdAt });
    }
    return this.get(r!.id);
  }

  async decide(id: string, decision: 'approve' | 'reject', note?: string | null, opts: { system?: boolean; at?: Date } = {}) {
    const c = ctx();
    if (!opts.system && !['owner', 'supervisor', 'sales_manager'].includes(c.role ?? '')) throw forbidden('اعتماد المرتجعات للمشرف أو مدير المبيعات');
    const r = await q1<any>(`SELECT * FROM returns WHERE id = $1 FOR UPDATE`, [id]);
    if (!r) throw notFound('المرتجع');
    if (r.status !== 'pending') throw new AppError('ALREADY_DECIDED', `المرتجع ${r.number} تمت معالجته مسبقاً`, 409);
    const decidedBy = opts.system ? null : c.userId;
    const at = opts.at ?? new Date();

    if (decision === 'reject') {
      if (!note) throw new AppError('NOTE_REQUIRED', 'سبب الرفض مطلوب');
      await q(`UPDATE returns SET status = 'rejected', decided_by = $2, decided_at = $3, decision_note = $4 WHERE id = $1`, [id, decidedBy, at, note]);
      await audit('reject', 'return', id, { note });
      return this.get(id);
    }

    const lines = await q<any>(`SELECT * FROM return_lines WHERE return_id = $1 ORDER BY product_id`, [id]);
    const doc = { type: r.kind, id };
    const target = r.kind === 'return' ? await this.stock.warehouse(r.warehouse_id) : await this.stock.damagedWarehouse();
    for (const l of lines) {
      const baseQty = D(l.base_qty);
      if (r.kind === 'return') await this.stock.costIn(l.product_id, baseQty, l.unit_cost);
      await this.stock.add(target.id, l.product_id, l.batch_id, baseQty, l.unit_cost, doc);
    }
    const creditNote = await nextNumber(SEQ.creditNote);
    const cost = D(r.cost_total);
    await this.posting.post({
      date: at, description: `${r.kind === 'return' ? 'مرتجع مبيعات' : 'توالف من السوق'} ${r.number} — إشعار دائن ${creditNote} — ${r.customer_name}`,
      sourceType: r.kind, sourceId: id,
      lines: [
        { account: 'SALES_RETURNS', debit: r.net_total, customerId: r.customer_id, repId: r.rep_id },
        { account: 'GST_OUTPUT', debit: r.tax_total },
        r.refund_method === 'cash'
          ? { account: 'CASH_REPS', credit: r.total, repId: r.rep_id }
          : { account: 'AR', credit: r.total, customerId: r.customer_id, repId: r.rep_id },
        r.kind === 'return'
          ? { account: 'INVENTORY', debit: cost, warehouseId: target.id }
          : { account: 'DAMAGE_LOSS', debit: cost, repId: r.rep_id, customerId: r.customer_id },
        { account: 'COGS', credit: cost, repId: r.rep_id },
      ],
    });
    await q(
      `UPDATE returns SET status = 'approved', decided_by = $2, decided_at = $3, decision_note = $4, credit_note_number = $5, einvoice_status = 'pending' WHERE id = $1`,
      [id, decidedBy, at, note ?? null, creditNote],
    );
    await audit('approve', 'return', id, { creditNote, system: !!opts.system });
    return this.get(id);
  }

  async get(id: string) {
    const r = await q1<any>(
      `SELECT r.*, u.full_name AS rep_name, d.full_name AS decided_by_name, i.number AS original_invoice_number
         FROM returns r JOIN users u ON u.id = r.rep_id LEFT JOIN users d ON d.id = r.decided_by LEFT JOIN invoices i ON i.id = r.original_invoice_id
        WHERE r.id = $1`,
      [id],
    );
    if (!r) throw notFound('المرتجع');
    if (ctx().role === 'rep' && r.rep_id !== ctx().userId) throw forbidden();
    r.lines = await q(`SELECT rl.*, b.batch_no FROM return_lines rl LEFT JOIN batches b ON b.id = rl.batch_id WHERE return_id = $1 ORDER BY line_no`, [id]);
    return r;
  }

  async list(f: { status?: string; kind?: string; from?: string; to?: string; customerId?: string }) {
    const c = ctx();
    return q(
      `SELECT r.id, r.number, r.kind, r.status, r.customer_id, r.customer_name, r.total, r.cost_total, r.refund_method, r.created_at,
              r.credit_note_number, r.reason, u.full_name AS rep_name,
              (SELECT count(*) FROM return_lines rl WHERE rl.return_id = r.id) AS lines_count
         FROM returns r JOIN users u ON u.id = r.rep_id
        WHERE ($1::text IS NULL OR r.status = $1) AND ($2::text IS NULL OR r.kind = $2)
          AND ($3::date IS NULL OR r.created_at >= $3::date) AND ($4::date IS NULL OR r.created_at < $4::date + 1)
          AND ($5::uuid IS NULL OR r.customer_id = $5) AND ($6 <> 'rep' OR r.rep_id = $7)
        ORDER BY r.created_at DESC LIMIT 300`,
      [f.status ?? null, f.kind ?? null, f.from ?? null, f.to ?? null, f.customerId ?? null, c.role, c.userId],
    );
  }
}
