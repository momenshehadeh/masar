import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { ctx, q, q1 } from '../../common/db';
import { AppError, forbidden, notFound } from '../../common/errors';
import { D, r3, s3, sum } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { zDate, zPos, zUuid, ZodPipe } from '../../common/zod';
import { priceFor } from '../catalog/pricing';
import { resolveUnit, toBase } from '../stock/units';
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

/** الطلبيات المسبقة: المندوب يسجّل طلب العميل، والمستودع يجهّز تحميل السيارة، والطلبية تتنفذ بفاتورة */
@Controller('orders')
@Roles('rep', 'sales_manager', 'supervisor', 'storekeeper', 'accountant')
export class OrdersController {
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
    const number = await nextNumber(SEQ.order);
    const o = await q1<{ id: string }>(
      `INSERT INTO sales_orders(tenant_id, number, client_uuid, customer_id, rep_id, delivery_date, est_total, notes)
       VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [number, b.clientUuid, customer.id, repId, b.deliveryDate, s3(estTotal), b.notes ?? null],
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
  list(@Query('status') status?: string, @Query('repId') repId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    const c = ctx();
    return q(
      `SELECT o.id, o.number, o.created_at, o.delivery_date, o.status, o.est_total, o.notes, o.cancel_reason, o.customer_id,
              cu.name AS customer_name, cu.code AS customer_code, u.full_name AS rep_name, i.number AS invoice_number, o.invoice_id, i.total AS invoice_total,
              (SELECT count(*) FROM sales_order_lines l WHERE l.order_id = o.id)::int AS lines
         FROM sales_orders o JOIN customers cu ON cu.id = o.customer_id JOIN users u ON u.id = o.rep_id LEFT JOIN invoices i ON i.id = o.invoice_id
        WHERE ($1::text IS NULL OR $1 = 'all' OR o.status = $1) AND ($2::uuid IS NULL OR o.rep_id = $2)
          AND ($3::date IS NULL OR o.delivery_date >= $3) AND ($4::date IS NULL OR o.delivery_date <= $4)
        ORDER BY (o.status = 'open') DESC, o.delivery_date, o.created_at DESC LIMIT 500`,
      [status || null, c.role === 'rep' ? c.userId : repId || null, from || null, to || null],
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
        WHERE o.status = 'open' AND o.delivery_date <= coalesce($1::date, current_date + 1)
        GROUP BY o.rep_id, u.full_name, w.id, w.name, l.product_id, p.sku, p.name, p.base_unit
        ORDER BY u.full_name, p.name`,
      [date || null],
    );
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    const o = await q1<any>(
      `SELECT o.*, cu.name AS customer_name, cu.code AS customer_code, cu.phone AS customer_phone, u.full_name AS rep_name, i.number AS invoice_number,
              cb.full_name AS closed_by_name
         FROM sales_orders o JOIN customers cu ON cu.id = o.customer_id JOIN users u ON u.id = o.rep_id
         LEFT JOIN invoices i ON i.id = o.invoice_id LEFT JOIN users cb ON cb.id = o.closed_by
        WHERE o.id = $1`,
      [id],
    );
    if (!o) throw notFound('الطلبية');
    if (ctx().role === 'rep' && o.rep_id !== ctx().userId) throw forbidden();
    o.lines = await q(
      `SELECT l.*, p.name AS product_name, p.sku, pu.name AS unit_name FROM sales_order_lines l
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
    if (o.status !== 'open') throw new AppError('ORDER_CLOSED', `الطلبية ${o.number} مغلقة`, 409);
    await q(`UPDATE sales_orders SET status = 'cancelled', cancel_reason = $2, closed_at = now(), closed_by = $3 WHERE id = $1`, [id, b.reason, ctx().userId]);
    await audit('cancel', 'sales_order', id, { reason: b.reason });
    return this.get(id);
  }
}
