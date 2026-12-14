import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { ctx, q, q1 } from '../../common/db';
import { AppError, forbidden, notFound } from '../../common/errors';
import { D, Decimal, r3, s3, sum } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { zDate, zPos, zUuid, ZodPipe } from '../../common/zod';
import { priceFor } from '../catalog/pricing';
import { resolveUnit, toBase } from '../stock/units';
import { PostingService } from '../accounting/posting.service';
import { InvoiceAdminService } from './invoice-admin.service';
import { lockCustomer } from './common';

const orderSchema = z.object({
  clientUuid: zUuid,
  customerId: zUuid,
  deliveryDate: zDate,
  notes: z.string().max(500).nullable().optional(),
  occurredAt: z.string().optional(),
  lines: z.array(z.object({ productId: zUuid, unitId: zUuid.optional(), qty: zPos })).min(1).max(200),
});
const cancelSchema = z.object({ reason: z.string().trim().min(3).max(300) });
const approveSchema = z.object({ note: z.string().max(300).nullable().optional() });
const fulfillSchema = z.object({
  warehouseId: zUuid.optional(),
  notes: z.string().max(500).nullable().optional(),
  /** الكميات المجهّزة فعلاً (إن نقص شيء بالمستودع)؛ بدونها تُنفّذ الطلبية كما هي */
  lines: z.array(z.object({ productId: zUuid, unitId: zUuid, qty: z.number().min(0) })).optional(),
});

/**
 * الطلبيات:
 * - مندوب الكاش فان: طلبية مسبقة، المستودع يجهّز تحميل السيارة، والمندوب يحوّلها لفاتورة من سيارته.
 * - مندوب الذمم: طلبية آجلة تُجهّز من المستودع وتُفوتر عند التنفيذ. إن تجاوزت سقف دين العميل تنتظر موافقة المدير.
 */
@Controller('orders')
@Roles('rep', 'sales_manager', 'supervisor', 'storekeeper', 'accountant')
export class OrdersController {
  constructor(private posting: PostingService, private invoiceAdmin: InvoiceAdminService) {}

  @Post()
  @Roles('rep')
  async create(@Body(new ZodPipe(orderSchema)) b: z.infer<typeof orderSchema>) {
    const existing = await q1<{ id: string }>(`SELECT id FROM sales_orders WHERE client_uuid = $1`, [b.clientUuid]);
    if (existing) return this.get(existing.id);
    const customer = await lockCustomer(b.customerId);
    const repId = ctx().userId!;
    if (customer.assigned_rep_id && customer.assigned_rep_id !== repId) throw forbidden('هذا العميل ليس ضمن عملائك');
    const lines = [];
    for (const l of b.lines) {
      const u = await resolveUnit(l.productId, l.unitId);
      if (!u.isActive) throw new AppError('PRODUCT_INACTIVE', `الصنف ${u.productName} موقوف`);
      let price = D(0);
      try { price = await priceFor(customer.price_list_id, u.productId, u.unitId, u.factor, u.productName); } catch { /* بدون سعر: يُسعّر عند الفاتورة */ }
      lines.push({ u, qty: l.qty, baseQty: toBase(l.qty, u.factor), price });
    }
    const estTotal = sum(lines, (l) => r3(D(l.qty).mul(l.price)));
    const rep = await q1<{ rep_type: string }>(`SELECT rep_type FROM users WHERE id = $1`, [repId]);
    const isCredit = rep?.rep_type === 'credit';
    // مندوب الذمم: الرصيد + طلبياته غير المفوترة + هذه الطلبية مقابل سقف الدين
    let status = 'open'; let approvalReason: string | null = null;
    if (isCredit) {
      const limit = D(customer.credit_limit);
      const balance = await this.posting.balance('AR', { customerId: customer.id });
      const pending = await q1<{ s: string }>(
        `SELECT coalesce(sum(est_total), 0) AS s FROM sales_orders WHERE customer_id = $1 AND fulfill_from = 'warehouse' AND status IN ('open', 'pending_approval')`,
        [customer.id],
      );
      const exposure = balance.add(D(pending!.s)).add(estTotal);
      if (limit.isZero()) { status = 'pending_approval'; approvalReason = `العميل نقدي (بدون سقف دين)، والطلبية آجلة بقيمة ${estTotal.toFixed(3)}`; }
      else if (exposure.gt(limit)) {
        status = 'pending_approval';
        approvalReason = `تجاوز سقف الدين: الرصيد ${balance.toFixed(3)} + طلبيات قيد التنفيذ ${D(pending!.s).toFixed(3)} + هذه الطلبية ${estTotal.toFixed(3)} = ${exposure.toFixed(3)} > السقف ${limit.toFixed(3)} (الزيادة ${Decimal.max(exposure.sub(limit), 0).toFixed(3)})`;
      }
    }
    const number = await nextNumber(SEQ.order);
    const o = await q1<{ id: string }>(
      `INSERT INTO sales_orders(tenant_id, number, client_uuid, customer_id, rep_id, delivery_date, est_total, notes, status, fulfill_from, approval_reason)
       VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [number, b.clientUuid, customer.id, repId, b.deliveryDate, s3(estTotal), b.notes ?? null, status, isCredit ? 'warehouse' : 'van', approvalReason],
    );
    for (const [i, l] of lines.entries()) {
      await q(
        `INSERT INTO sales_order_lines(tenant_id, order_id, line_no, product_id, unit_id, qty, base_qty, est_price) VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7)`,
        [o!.id, i + 1, l.u.productId, l.u.unitId, l.qty, s3(l.baseQty), s3(l.price)],
      );
    }
    await audit('create', 'sales_order', o!.id, { number, customer: customer.name });
    return this.get(o!.id);
  }

  @Get()
  list(@Query('status') status?: string, @Query('repId') repId?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('fulfillFrom') fulfillFrom?: string) {
    const c = ctx();
    return q(
      `SELECT o.id, o.number, o.created_at, o.delivery_date, o.status, o.est_total, o.notes, o.cancel_reason, o.customer_id, o.fulfill_from, o.approval_reason,
              cu.name AS customer_name, cu.code AS customer_code, u.full_name AS rep_name, i.number AS invoice_number, o.invoice_id, i.total AS invoice_total,
              (SELECT count(*) FROM sales_order_lines l WHERE l.order_id = o.id)::int AS lines
         FROM sales_orders o JOIN customers cu ON cu.id = o.customer_id JOIN users u ON u.id = o.rep_id LEFT JOIN invoices i ON i.id = o.invoice_id
        WHERE ($1::text IS NULL OR $1 = 'all' OR o.status = $1) AND ($2::uuid IS NULL OR o.rep_id = $2)
          AND ($3::date IS NULL OR o.delivery_date >= $3) AND ($4::date IS NULL OR o.delivery_date <= $4)
          AND ($5::text IS NULL OR o.fulfill_from = $5)
        ORDER BY (o.status = 'pending_approval') DESC, (o.status = 'open') DESC, o.delivery_date, o.created_at DESC LIMIT 500`,
      [status || null, c.role === 'rep' ? c.userId : repId || null, from || null, to || null, fulfillFrom || null],
    );
  }

  /** تجهيز التحميل: مجموع الطلبيات المفتوحة لكل مندوب حتى تاريخ التسليم، مقابل الموجود في سيارته */
  @Get('loading')
  @Roles('sales_manager', 'supervisor', 'storekeeper', 'accountant')
  loading(@Query('date') date?: string) {
    return q(
      `SELECT o.rep_id, u.full_name AS rep_name, w.id AS van_id, w.name AS van_name, l.product_id, p.sku, p.name AS product_name, p.base_unit,
              sum(l.base_qty) AS ordered, count(DISTINCT o.id)::int AS orders,
              coalesce((SELECT sum(sb.qty) FROM stock_balances sb WHERE sb.warehouse_id = w.id AND sb.product_id = l.product_id), 0) AS in_van
         FROM sales_orders o JOIN sales_order_lines l ON l.order_id = o.id JOIN users u ON u.id = o.rep_id JOIN products p ON p.id = l.product_id
         LEFT JOIN warehouses w ON w.rep_id = o.rep_id AND w.type = 'van'
        WHERE o.status = 'open' AND o.fulfill_from = 'van' AND o.delivery_date <= coalesce($1::date, current_date + 1)
        GROUP BY o.rep_id, u.full_name, w.id, w.name, l.product_id, p.sku, p.name, p.base_unit
        ORDER BY u.full_name, p.name`,
      [date || null],
    );
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    const o = await q1<any>(
      `SELECT o.*, cu.name AS customer_name, cu.code AS customer_code, cu.phone AS customer_phone, u.full_name AS rep_name, i.number AS invoice_number,
              cb.full_name AS closed_by_name, ab.full_name AS approved_by_name, cu.credit_limit,
              (SELECT coalesce(sum(jl.debit - jl.credit), 0) FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'AR'
                WHERE jl.customer_id = o.customer_id) AS customer_balance
         FROM sales_orders o JOIN customers cu ON cu.id = o.customer_id JOIN users u ON u.id = o.rep_id
         LEFT JOIN invoices i ON i.id = o.invoice_id LEFT JOIN users cb ON cb.id = o.closed_by LEFT JOIN users ab ON ab.id = o.approved_by
        WHERE o.id = $1`,
      [id],
    );
    if (!o) throw notFound('الطلبية');
    if (ctx().role === 'rep' && o.rep_id !== ctx().userId) throw forbidden();
    o.lines = await q(
      `SELECT l.*, p.name AS product_name, p.sku, pu.name AS unit_name, pu.factor AS unit_factor, p.base_unit FROM sales_order_lines l
         JOIN products p ON p.id = l.product_id JOIN product_units pu ON pu.id = l.unit_id WHERE l.order_id = $1 ORDER BY l.line_no`,
      [id],
    );
    return o;
  }

  @Post(':id/cancel')
  @Roles('rep', 'sales_manager', 'supervisor')
  async cancel(@Param('id') id: string, @Body(new ZodPipe(cancelSchema)) b: z.infer<typeof cancelSchema>) {
    const o = await q1<any>(`SELECT id, number, status, rep_id FROM sales_orders WHERE id = $1 FOR UPDATE`, [id]);
    if (!o) throw notFound('الطلبية');
    if (ctx().role === 'rep' && o.rep_id !== ctx().userId) throw forbidden();
    if (!['open', 'pending_approval'].includes(o.status)) throw new AppError('ORDER_CLOSED', `الطلبية ${o.number} مغلقة`, 409);
    await q(`UPDATE sales_orders SET status = 'cancelled', cancel_reason = $2, closed_at = now(), closed_by = $3 WHERE id = $1`, [id, b.reason, ctx().userId]);
    await audit('cancel', 'sales_order', id, { reason: b.reason });
    return this.get(id);
  }

  /** موافقة المدير على طلبية تجاوزت سقف الدين (الرفض = إلغاء بسبب) */
  @Post(':id/approve')
  @Roles('sales_manager', 'supervisor')
  async approve(@Param('id') id: string, @Body(new ZodPipe(approveSchema)) b: z.infer<typeof approveSchema>) {
    const o = await q1<any>(`SELECT id, number, status FROM sales_orders WHERE id = $1 FOR UPDATE`, [id]);
    if (!o) throw notFound('الطلبية');
    if (o.status !== 'pending_approval') throw new AppError('ORDER_NOT_PENDING', `الطلبية ${o.number} لا تنتظر موافقة`, 409);
    await q(`UPDATE sales_orders SET status = 'open', approved_by = $2, approved_at = now() WHERE id = $1`, [id, ctx().userId]);
    await audit('approve', 'sales_order', id, { note: b.note ?? null });
    return this.get(id);
  }

  /** تنفيذ طلبية مندوب الذمم من المستودع: فاتورة آجلة باسم المندوب، والبضاعة تطلع من المستودع */
  @Post(':id/fulfill')
  @Roles('storekeeper', 'accountant', 'sales_manager')
  async fulfill(@Param('id') id: string, @Body(new ZodPipe(fulfillSchema)) b: z.infer<typeof fulfillSchema>) {
    const o = await q1<any>(`SELECT * FROM sales_orders WHERE id = $1 FOR UPDATE`, [id]);
    if (!o) throw notFound('الطلبية');
    if (o.fulfill_from !== 'warehouse') throw new AppError('ORDER_VAN', 'هذه طلبية كاش فان، المندوب يحوّلها لفاتورة من سيارته', 409);
    if (o.status === 'pending_approval') throw new AppError('ORDER_NOT_APPROVED', `الطلبية ${o.number} بانتظار موافقة المدير`, 409);
    if (o.status !== 'open') throw new AppError('ORDER_CLOSED', `الطلبية ${o.number} ${o.status === 'fulfilled' ? 'منفذة' : 'ملغاة'}`, 409);
    const wh = b.warehouseId
      ? await q1<any>(`SELECT id, type, name FROM warehouses WHERE id = $1`, [b.warehouseId])
      : await q1<any>(`SELECT id, type, name FROM warehouses WHERE type = 'main' AND is_active ORDER BY code LIMIT 1`);
    if (!wh) throw notFound('المستودع');
    if (wh.type !== 'main') throw new AppError('WAREHOUSE_NOT_MAIN', 'طلبيات مندوب الذمم تُجهّز من مستودع رئيسي');
    const orderLines = await q<any>(`SELECT product_id, unit_id, qty, est_price FROM sales_order_lines WHERE order_id = $1 ORDER BY line_no`, [id]);
    const picked = b.lines ?? orderLines.map((l) => ({ productId: l.product_id, unitId: l.unit_id, qty: Number(l.qty) }));
    const lines = picked.filter((l) => l.qty > 0).map((l) => {
      const ol = orderLines.find((x) => x.product_id === l.productId && x.unit_id === l.unitId);
      if (!ol) throw new AppError('ORDER_LINE', 'صنف غير موجود في الطلبية');
      if (D(l.qty).gt(D(ol.qty))) throw new AppError('ORDER_LINE_QTY', 'الكمية المجهّزة أكبر من المطلوبة');
      return { productId: l.productId, unitId: l.unitId, qty: s3(D(l.qty)), ...(D(ol.est_price).gt(0) ? { unitPrice: Number(ol.est_price) } : {}) };
    });
    if (!lines.length) throw new AppError('ORDER_EMPTY', 'لا توجد كميات للتنفيذ؛ ألغِ الطلبية بدلاً من ذلك');
    const inv = await this.invoiceAdmin.createManual({
      clientUuid: o.client_uuid, customerId: o.customer_id, warehouseId: wh.id, repId: o.rep_id, paymentType: 'credit',
      notes: [`طلبية ${o.number}`, b.notes].filter(Boolean).join(' · '), lines,
    });
    await q(`UPDATE sales_orders SET status = 'fulfilled', invoice_id = $2, closed_at = now(), closed_by = $3 WHERE id = $1`, [id, inv.id, ctx().userId]);
    await audit('fulfill', 'sales_order', id, { invoice: inv.number, warehouse: wh.name });
    return { order: await this.get(id), invoice: inv };
  }
}
