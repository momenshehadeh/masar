import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { ctx, q, q1 } from '../../common/db';
import { AppError, notFound } from '../../common/errors';
import { calcLine, D, Decimal, r3, s3, s6, sum } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { zPos, zUuid } from '../../common/zod';
import { config } from '../../config';
import { localDate, PostingService } from '../accounting/posting.service';
import { priceFor } from '../catalog/pricing';
import { moneyAccount } from '../finance/finance.service';
import { StockService } from '../stock/stock.service';
import { resolveUnit, toBase } from '../stock/units';
import { tenant } from './common';
import { InvoicesService } from './invoices.service';

const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ غير صالح');

export const manualInvoiceSchema = z.object({
  clientUuid: zUuid,
  customerId: zUuid,
  warehouseId: zUuid,
  repId: zUuid.nullable().optional(),
  paymentType: z.enum(['cash', 'credit']),
  moneyAccountId: zUuid.nullable().optional(),
  issuedOn: zDay.optional(),
  notes: z.string().max(500).nullable().optional(),
  lines: z.array(z.object({
    productId: zUuid,
    unitId: zUuid.optional(),
    qty: zPos,
    unitPrice: z.number().min(0).optional(),
    discountPct: z.number().min(0).max(100).optional(),
  })).min(1).max(200),
});
export type ManualInvoiceInput = z.infer<typeof manualInvoiceSchema>;

export const cancelInvoiceSchema = z.object({ reason: z.string().trim().min(3, 'سبب الإلغاء مطلوب').max(300) });
export const replaceInvoiceSchema = manualInvoiceSchema.extend({ reason: z.string().trim().min(3, 'سبب التعديل مطلوب').max(300) });

/**
 * أدوات المحاسب على الفواتير:
 * - فاتورة يدوية من أي مستودع (فواتير ورقية، مبيعات المكتب، تصحيحات).
 * - إلغاء فاتورة: لا تُحذف ولا تُعدّل؛ يصدر إشعار دائن كامل يعكس المخزون والقيد.
 * - تعديل فاتورة = إلغاء بإشعار دائن + فاتورة جديدة مرتبطة بها (هذا ما يقبله نظام الفوترة الوطني).
 */
@Injectable()
export class InvoiceAdminService {
  constructor(private stock: StockService, private posting: PostingService, private invoices: InvoicesService) {}

  async createManual(input: ManualInvoiceInput, opts: { replacesInvoiceId?: string; defaultRepId?: string } = {}) {
    const existing = await q1<{ id: string }>(`SELECT id FROM invoices WHERE client_uuid = $1`, [input.clientUuid]);
    if (existing) return this.invoices.get(existing.id);

    const t = await tenant();
    const customer = await q1<any>(`SELECT * FROM customers WHERE id = $1 FOR UPDATE`, [input.customerId]);
    if (!customer) throw notFound('العميل');
    const wh = await q1<any>(`SELECT id, type, name, rep_id, is_active FROM warehouses WHERE id = $1`, [input.warehouseId]);
    if (!wh) throw notFound('المستودع');
    if (!wh.is_active) throw new AppError('WAREHOUSE_INACTIVE', `${wh.name} موقوف`);
    if (wh.type === 'damaged') throw new AppError('WAREHOUSE_DAMAGED', 'لا يمكن البيع من مستودع التوالف');

    const repId: string = input.repId ?? opts.defaultRepId ?? wh.rep_id ?? customer.assigned_rep_id ?? ctx().userId!;
    const rep = await q1(`SELECT id FROM users WHERE id = $1`, [repId]);
    if (!rep) throw notFound('المندوب');

    // ---- التاريخ: اليوم أو تاريخ سابق (فاتورة ورقية)، والفترات المقفلة يرفضها القيد ----
    const today = localDate(new Date());
    let issuedAt = new Date();
    if (input.issuedOn && input.issuedOn !== today) {
      if (input.issuedOn > today) throw new AppError('FUTURE_DATE', 'لا يمكن إصدار فاتورة بتاريخ لاحق');
      issuedAt = new Date((await q1<{ t: string }>(`SELECT (($1::date + time '12:00') AT TIME ZONE '${config.timezone}')::text AS t`, [input.issuedOn]))!.t);
    }

    // ---- الأسطر: السعر من قائمة أسعار العميل ما لم يكتبه المحاسب ----
    const lines: any[] = [];
    for (const [i, l] of input.lines.entries()) {
      const u = await resolveUnit(l.productId, l.unitId);
      const unitPrice = l.unitPrice != null ? D(l.unitPrice) : await priceFor(customer.price_list_id, u.productId, u.unitId, u.factor, u.productName);
      const discountPct = l.discountPct ?? 0;
      const c = calcLine({ qty: l.qty, unitPrice, discountPct, taxRate: u.taxRate, pricesIncludeTax: t.prices_include_tax });
      lines.push({ lineNo: i + 1, u, qty: l.qty, baseQty: toBase(l.qty, u.factor), unitPrice, discountPct, ...c });
    }
    const totals = {
      gross: sum(lines, (l) => l.gross), discount: sum(lines, (l) => l.discount), net: sum(lines, (l) => l.net),
      tax: sum(lines, (l) => l.tax), total: sum(lines, (l) => l.total),
    };

    // ---- جهة النقدية للفاتورة النقدية ----
    let cashLine: any = null;
    if (input.paymentType === 'cash') {
      if (input.moneyAccountId) {
        const m = await moneyAccount(input.moneyAccountId);
        cashLine = { account: { id: m.account_id }, debit: totals.total };
      } else if (wh.type === 'van' && wh.rep_id) {
        cashLine = { account: 'CASH_REPS', debit: totals.total, repId: wh.rep_id };
      } else {
        cashLine = { account: 'CASH_MAIN', debit: totals.total };
      }
    }

    const invoiceId = randomUUID();
    const doc = { type: 'invoice', id: invoiceId };
    const costByLine = new Map<number, { unitCost: Decimal; cost: Decimal }>();
    for (const l of [...lines].sort((a, b) => a.u.productId.localeCompare(b.u.productId))) {
      const unitCost = await this.stock.costOut(l.u.productId, l.baseQty);
      await this.stock.removeFEFO(wh.id, l.u.productId, l.baseQty, unitCost, doc, { productName: l.u.productName });
      costByLine.set(l.lineNo, { unitCost, cost: r3(unitCost.mul(l.baseQty)) });
    }
    const costTotal = sum([...costByLine.values()], (c) => c.cost);

    const dueDate = new Date(issuedAt.getTime() + (input.paymentType === 'credit' ? customer.payment_terms_days : 0) * 86400000);
    const number = await nextNumber(SEQ.invoice);
    await q(
      `INSERT INTO invoices(id, tenant_id, number, client_uuid, customer_id, customer_name, customer_tax_number, rep_id, warehouse_id, payment_type,
                            prices_include_tax, issued_at, due_date, gross_total, discount_total, net_total, tax_total, total, cost_total, notes,
                            source, created_by, replaces_invoice_id)
       VALUES ($1, app_tenant_id(), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'manual',$20,$21)`,
      [invoiceId, number, input.clientUuid, customer.id, customer.name, customer.tax_number, repId, wh.id, input.paymentType, t.prices_include_tax,
        issuedAt, dueDate.toISOString().slice(0, 10), s3(totals.gross), s3(totals.discount), s3(totals.net), s3(totals.tax), s3(totals.total), s3(costTotal),
        input.notes ?? null, ctx().userId, opts.replacesInvoiceId ?? null],
    );
    for (const l of lines) {
      const c = costByLine.get(l.lineNo)!;
      await q(
        `INSERT INTO invoice_lines(tenant_id, invoice_id, line_no, product_id, product_name, unit_id, unit_name, qty, base_qty, unit_price, gross,
                                   discount_pct, discount_amount, net, tax_category_code, tax_rate, tax_amount, total, unit_cost, cost_amount)
         VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [invoiceId, l.lineNo, l.u.productId, l.u.productName, l.u.unitId, l.u.unitName, l.qty, s3(l.baseQty), s3(l.unitPrice), s3(l.gross),
          l.discountPct, s3(l.discount), s3(l.net), l.u.taxCategoryCode, l.u.taxRate, s3(l.tax), s3(l.total), s6(c.unitCost), s3(c.cost)],
      );
    }

    await this.posting.post({
      date: issuedAt, description: `فاتورة مبيعات ${number} (يدوية) — ${customer.name}`, sourceType: 'invoice', sourceId: invoiceId,
      lines: [
        cashLine ?? { account: 'AR', debit: totals.total, customerId: customer.id, repId },
        { account: 'SALES', credit: totals.net, customerId: customer.id, repId },
        { account: 'GST_OUTPUT', credit: totals.tax },
        { account: 'COGS', debit: costTotal, repId },
        { account: 'INVENTORY', credit: costTotal, warehouseId: wh.id },
      ],
    });
    await audit('create', 'invoice', invoiceId, { number, total: s3(totals.total), manual: true, replaces: opts.replacesInvoiceId ?? null });
    return this.invoices.get(invoiceId);
  }

  /** إلغاء فاتورة بإشعار دائن كامل: يرجع المخزون لنفس الدفعات ويعكس القيد كما هو */
  async cancel(id: string, reason: string, opts: { replacing?: boolean } = {}) {
    const inv = await q1<any>(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [id]);
    if (!inv) throw notFound('الفاتورة');
    if (inv.cancelled_at) throw new AppError('ALREADY_CANCELLED', `الفاتورة ${inv.number} ملغاة مسبقاً`, 409);
    const paid = await q1<{ s: string }>(`SELECT coalesce(sum(amount), 0) AS s FROM payment_allocations WHERE invoice_id = $1`, [id]);
    if (D(paid!.s).gt(0)) {
      throw new AppError('INVOICE_HAS_PAYMENTS', `على الفاتورة ${inv.number} دفعات بقيمة ${D(paid!.s).toFixed(3)}؛ لا يمكن إلغاؤها`, 409);
    }
    const ret = await q1<{ number: string }>(`SELECT number FROM returns WHERE original_invoice_id = $1 AND status <> 'rejected' LIMIT 1`, [id]);
    if (ret) throw new AppError('INVOICE_HAS_RETURNS', `على الفاتورة ${inv.number} مرتجع (${ret.number})؛ لا يمكن إلغاؤها`, 409);

    const lines = await q<any>(`SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no`, [id]);
    const returnId = randomUUID();
    const at = new Date();

    // ---- المخزون: يرجع لنفس المستودع والدفعات وبنفس التكلفة ----
    const movs = await q<any>(
      `SELECT product_id, batch_id, -qty AS qty, unit_cost FROM stock_movements WHERE doc_type = 'invoice' AND doc_id = $1 ORDER BY product_id, id`, [id]);
    for (const m of movs) {
      const qty = D(m.qty);
      await this.stock.costIn(m.product_id, qty, m.unit_cost);
      await this.stock.add(inv.warehouse_id, m.product_id, m.batch_id, qty, m.unit_cost, { type: 'invoice_cancel', id: returnId });
    }

    // ---- الإشعار الدائن: يُرسل للفوترة الوطنية فقط إن كانت الفاتورة الأصلية مقبولة هناك ----
    const sendCredit = inv.einvoice_status === 'accepted';
    const number = await nextNumber(SEQ.return);
    const creditNote = await nextNumber(SEQ.creditNote);
    const label = opts.replacing ? 'تعديل فاتورة' : 'إلغاء فاتورة';
    await q(
      `INSERT INTO returns(id, tenant_id, number, client_uuid, kind, customer_id, customer_name, customer_tax_number, rep_id, warehouse_id,
                           original_invoice_id, refund_method, status, reason, prices_include_tax, net_total, tax_total, total, cost_total,
                           created_at, decided_by, decided_at, decision_note, credit_note_number, einvoice_status, is_cancellation)
       VALUES ($1, app_tenant_id(), $2, $3, 'return', $4, $5, $6, $7, $8, $9, $10, 'approved', $11, $12, $13, $14, $15, $16,
               $17, $18, $17, $19, $20, $21, true)`,
      [returnId, number, randomUUID(), inv.customer_id, inv.customer_name, inv.customer_tax_number, inv.rep_id, inv.warehouse_id, id,
        inv.payment_type === 'cash' ? 'cash' : 'credit', `${label}: ${reason}`, inv.prices_include_tax, inv.net_total, inv.tax_total, inv.total, inv.cost_total,
        at, ctx().userId, label, creditNote, sendCredit ? 'pending' : null],
    );
    for (const l of lines) {
      await q(
        `INSERT INTO return_lines(tenant_id, return_id, line_no, product_id, product_name, unit_id, unit_name, qty, base_qty, unit_price, net,
                                  tax_category_code, tax_rate, tax_amount, total, reason_code, unit_cost)
         VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'other',$15)`,
        [returnId, l.line_no, l.product_id, l.product_name, l.unit_id, l.unit_name, l.qty, l.base_qty, l.unit_price, l.net,
          l.tax_category_code, l.tax_rate, l.tax_amount, l.total, l.unit_cost],
      );
    }

    // ---- القيد: عكس قيد الفاتورة الأصلية سطراً بسطر (نفس الحسابات ونفس الصندوق) ----
    const jl = await q<any>(
      `SELECT jl.account_id, jl.debit, jl.credit, jl.customer_id, jl.supplier_id, jl.rep_id, jl.warehouse_id
         FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
        WHERE je.source_type = 'invoice' AND je.source_id = $1`, [id]);
    if (!jl.length) throw new AppError('NO_JOURNAL', `لا يوجد قيد للفاتورة ${inv.number}`, 500);
    await this.posting.post({
      date: at, description: `${label} ${inv.number} — إشعار دائن ${creditNote} — ${inv.customer_name}`, sourceType: 'invoice_cancel', sourceId: returnId,
      lines: jl.map((l) => ({
        account: { id: l.account_id }, debit: D(l.credit), credit: D(l.debit),
        customerId: l.customer_id ?? undefined, supplierId: l.supplier_id ?? undefined, repId: l.rep_id ?? undefined, warehouseId: l.warehouse_id ?? undefined,
      })),
    });

    await q(
      `UPDATE invoices SET cancelled_at = $2, cancelled_by = $3, cancel_reason = $4, cancel_return_id = $5,
              einvoice_status = CASE WHEN einvoice_status = 'accepted' THEN einvoice_status ELSE 'skipped' END
        WHERE id = $1`,
      [id, at, ctx().userId, reason, returnId],
    );
    await audit(opts.replacing ? 'replace' : 'cancel', 'invoice', id, { number: inv.number, creditNote, reason });
    return { invoiceId: id, returnId, creditNote, original: inv };
  }

  /** تعديل: إشعار دائن للفاتورة القديمة + فاتورة جديدة بالبيانات المعدّلة (نفس المعاملة) */
  async replace(id: string, input: ManualInvoiceInput & { reason: string }) {
    const { original } = await this.cancel(id, input.reason, { replacing: true });
    const { reason, ...body } = input;
    const created = await this.createManual(body, { replacesInvoiceId: id, defaultRepId: original.rep_id });
    await q(`UPDATE invoices SET replaced_by_invoice_id = $2 WHERE id = $1`, [id, created.id]);
    return created;
  }
}
