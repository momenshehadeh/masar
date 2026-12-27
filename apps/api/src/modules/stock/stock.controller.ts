import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { ctx, q, q1 } from '../../common/db';
import { forbidden, notFound } from '../../common/errors';
import { zDate, zUuid, ZodPipe } from '../../common/zod';
import { CARTON_JOIN, StockReportsService } from './stock-reports.service';
import { adjustmentSchema, receiptSchema, StockDocsService, transferSchema } from './stock-docs.service';

const warehouseSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['main', 'branch', 'van', 'damaged']),
  vehiclePlate: z.string().optional().nullable(),
  repId: zUuid.optional().nullable(),
  isActive: z.boolean().optional(),
});

const opt = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === '' ? undefined : v), s.optional());
const reportQuery = z.object({ from: zDate, to: zDate, warehouseId: opt(zUuid) });
const movementsQuery = reportQuery.extend({ productId: opt(zUuid), direction: opt(z.enum(['in', 'out'])) });

@Controller()
export class StockController {
  constructor(private docs: StockDocsService, private reports: StockReportsService) {}

  @Get('warehouses')
  warehouses() {
    return q(
      `SELECT w.id, w.code, w.name, w.type, w.vehicle_plate, w.rep_id, u.full_name AS rep_name, w.is_active
         FROM warehouses w LEFT JOIN users u ON u.id = w.rep_id
        WHERE ($1 <> 'rep' OR w.rep_id = $2 OR w.type <> 'van')
        ORDER BY CASE w.type WHEN 'main' THEN 1 WHEN 'branch' THEN 2 WHEN 'van' THEN 3 ELSE 4 END, w.code`,
      [ctx().role, ctx().userId],
    );
  }

  @Post('warehouses')
  @Roles('storekeeper', 'sales_manager')
  async createWarehouse(@Body(new ZodPipe(warehouseSchema)) b: z.infer<typeof warehouseSchema>) {
    const w = await q1(
      `INSERT INTO warehouses(tenant_id, code, name, type, vehicle_plate, rep_id) VALUES (app_tenant_id(), $1, $2, $3, $4, $5) RETURNING *`,
      [b.code, b.name, b.type, b.vehiclePlate ?? null, b.type === 'van' ? (b.repId ?? null) : null],
    );
    await audit('create', 'warehouse', w.id, b);
    return w;
  }

  @Patch('warehouses/:id')
  @Roles('storekeeper', 'sales_manager')
  async updateWarehouse(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(warehouseSchema.partial())) b: Partial<z.infer<typeof warehouseSchema>>) {
    const w = await q1(
      `UPDATE warehouses SET code = coalesce($2, code), name = coalesce($3, name), vehicle_plate = coalesce($4, vehicle_plate),
              rep_id = CASE WHEN $5::boolean THEN $6::uuid ELSE rep_id END, is_active = coalesce($7, is_active)
        WHERE id = $1 RETURNING *`,
      [id, b.code ?? null, b.name ?? null, b.vehiclePlate ?? null, b.repId !== undefined, b.repId ?? null, b.isActive ?? null],
    );
    if (!w) throw notFound('المستودع');
    await audit('update', 'warehouse', id, b);
    return w;
  }

  /** أرصدة المخزون لمستودع (أو لكل المستودعات) مع الدفعات والقيمة */
  @Get('stock/balances')
  async balances(@Query('warehouseId') warehouseId?: string) {
    if (ctx().role === 'rep') {
      const van = await q1<{ id: string }>(`SELECT id FROM warehouses WHERE rep_id = $1 AND type = 'van'`, [ctx().userId]);
      if (!van || (warehouseId && warehouseId !== van.id)) throw forbidden();
      warehouseId = van.id;
    }
    // المندوب لا يرى التكلفة ولا قيمة المخزون
    const showCost = ctx().role !== 'rep';
    return q(
      `SELECT sb.warehouse_id, w.name AS warehouse_name, p.id AS product_id, p.sku, p.barcode, p.sap_code, p.name AS product_name, p.base_unit,
              big.name AS carton_unit, big.factor::text AS carton_factor,
              sum(sb.qty) AS qty,
              CASE WHEN $2 THEN pc.avg_cost END AS avg_cost,
              CASE WHEN $2 THEN round(sum(sb.qty) * coalesce(pc.avg_cost, 0), 3) END AS value,
              json_agg(json_build_object('batchId', b.id, 'batchNo', b.batch_no, 'expiryDate', b.expiry_date, 'qty', sb.qty::text) ORDER BY b.expiry_date NULLS LAST)
                FILTER (WHERE b.id IS NOT NULL) AS batches,
              min(b.expiry_date) AS nearest_expiry
         FROM stock_balances sb
         JOIN products p ON p.id = sb.product_id
         JOIN warehouses w ON w.id = sb.warehouse_id
         LEFT JOIN batches b ON b.id = sb.batch_id
         LEFT JOIN product_costs pc ON pc.product_id = p.id
         ${CARTON_JOIN}
        WHERE sb.qty > 0 AND ($1::uuid IS NULL OR sb.warehouse_id = $1)
        GROUP BY sb.warehouse_id, w.name, p.id, p.sku, p.barcode, p.sap_code, p.name, p.base_unit, big.name, big.factor, pc.avg_cost
        ORDER BY w.name, p.name`,
      [warehouseId ?? null, showCost],
    );
  }

  /** أصناف قريبة من الانتهاء خلال N يوم */
  @Get('stock/expiring')
  async expiring(@Query('days') days = '30') {
    // المندوب يرى سيارته فقط
    const van = ctx().role === 'rep'
      ? (await q1<{ id: string }>(`SELECT id FROM warehouses WHERE rep_id = $1 AND type = 'van'`, [ctx().userId]))?.id ?? '00000000-0000-0000-0000-000000000000'
      : null;
    return q(
      `SELECT w.name AS warehouse_name, p.sku, p.name AS product_name, b.batch_no, b.expiry_date, sb.qty,
              (b.expiry_date - current_date) AS days_left
         FROM stock_balances sb JOIN batches b ON b.id = sb.batch_id JOIN products p ON p.id = sb.product_id
         JOIN warehouses w ON w.id = sb.warehouse_id
        WHERE sb.qty > 0 AND w.type <> 'damaged' AND b.expiry_date <= current_date + $1::int
          AND ($2::uuid IS NULL OR sb.warehouse_id = $2)
        ORDER BY b.expiry_date`,
      [Math.min(Math.max(Number(days) || 30, 1), 3650), van],
    );
  }

  /** حركات الأصناف: متى دخل ومتى خرج، من وين ولوين، وبأي كمية. مع صنف محدد يظهر الرصيد بعد كل حركة */
  @Get('stock/movements')
  @Roles('storekeeper', 'supervisor', 'sales_manager', 'accountant')
  movements(@Query(new ZodPipe(movementsQuery)) f: z.infer<typeof movementsQuery>) {
    return this.reports.movements(f);
  }

  /** تقرير المخزون لمدة محددة (يُصدَّر إكسل من الواجهة) */
  @Get('stock/report')
  @Roles('storekeeper', 'supervisor', 'sales_manager', 'accountant')
  report(@Query(new ZodPipe(reportQuery)) f: z.infer<typeof reportQuery>) {
    return this.reports.report(f);
  }

  @Get('stock/documents')
  @Roles('storekeeper', 'supervisor', 'sales_manager', 'accountant')
  list(@Query('type') type?: string, @Query('warehouseId') warehouseId?: string) {
    return this.docs.list({ type, warehouseId });
  }

  @Get('stock/documents/:id')
  @Roles('storekeeper', 'supervisor', 'sales_manager', 'accountant')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.docs.get(id);
  }

  @Post('stock/receipts')
  @Roles('storekeeper', 'accountant')
  receipt(@Body(new ZodPipe(receiptSchema)) b: z.infer<typeof receiptSchema>) {
    return this.docs.receipt(b);
  }

  @Post('stock/transfers')
  @Roles('storekeeper', 'supervisor')
  transfer(@Body(new ZodPipe(transferSchema)) b: z.infer<typeof transferSchema>) {
    return this.docs.transfer(b);
  }

  @Post('stock/adjustments')
  @Roles('storekeeper', 'accountant')
  adjustment(@Body(new ZodPipe(adjustmentSchema)) b: z.infer<typeof adjustmentSchema>) {
    return this.docs.adjustment(b);
  }
}
