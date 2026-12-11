import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { q, q1 } from '../../common/db';
import { notFound } from '../../common/errors';
import { D, s3 } from '../../common/money';
import { zDate, ZodPipe } from '../../common/zod';

const vehicleSchema = z.object({
  vehiclePlate: z.string().trim().max(30).nullable().optional(),
  vehicleMake: z.string().trim().max(60).nullable().optional(),
  vehicleModel: z.string().trim().max(60).nullable().optional(),
  vehicleYear: z.number().int().min(1980).max(2100).nullable().optional(),
  licenseExpiry: zDate.nullable().optional(),
  insuranceExpiry: zDate.nullable().optional(),
});

/** تصنيفات تكلفة السيارة حسب رمز حساب المصروف */
const FUEL = '5303';
const MAINT = '5304';

const range = (from?: string, to?: string) => [from ?? null, to ?? null];
const EXP_RANGE = `($2::date IS NULL OR e.expense_date >= $2::date) AND ($3::date IS NULL OR e.expense_date < $3::date + 1)`;
const INV_RANGE = `($2::date IS NULL OR i.issued_at >= $2::date) AND ($3::date IS NULL OR i.issued_at < $3::date + 1)`;

/**
 * ملف السيارة: بيانات الترخيص والتأمين، وتكلفتها (وقود، صيانة، غيرها من المصاريف المربوطة بها)
 * مقابل مبيعاتها، والكيلومترات من قراءات العدّاد على فواتير الوقود.
 */
@Controller('vehicles')
@Roles('accountant', 'sales_manager', 'supervisor', 'storekeeper')
export class VehiclesController {
  private async rows(id: string | null, from?: string, to?: string) {
    return q<any>(
      `SELECT w.id, w.code, w.name, w.vehicle_plate, w.vehicle_make, w.vehicle_model, w.vehicle_year, w.is_active,
              w.license_expiry, w.insurance_expiry, u.full_name AS rep_name, w.rep_id,
              (w.license_expiry - (now() AT TIME ZONE 'Asia/Amman')::date) AS license_days,
              (w.insurance_expiry - (now() AT TIME ZONE 'Asia/Amman')::date) AS insurance_days,
              coalesce(x.fuel, 0) AS fuel, coalesce(x.maintenance, 0) AS maintenance, coalesce(x.other, 0) AS other,
              coalesce(x.fuel, 0) + coalesce(x.maintenance, 0) + coalesce(x.other, 0) AS cost,
              x.km, coalesce(s.sales, 0) AS sales, coalesce(s.invoices, 0) AS invoices
         FROM warehouses w
         LEFT JOIN users u ON u.id = w.rep_id
         LEFT JOIN LATERAL (
           SELECT sum(e.amount) FILTER (WHERE a.code = '${FUEL}') AS fuel,
                  sum(e.amount) FILTER (WHERE a.code = '${MAINT}') AS maintenance,
                  sum(e.amount) FILTER (WHERE a.code NOT IN ('${FUEL}', '${MAINT}')) AS other,
                  max(e.odometer) - min(e.odometer) AS km
             FROM expenses e JOIN accounts a ON a.id = e.account_id
            WHERE e.warehouse_id = w.id AND e.status = 'posted' AND ${EXP_RANGE}
         ) x ON true
         LEFT JOIN LATERAL (
           SELECT sum(i.net_total) AS sales, count(*)::int AS invoices FROM invoices i WHERE i.warehouse_id = w.id AND ${INV_RANGE}
         ) s ON true
        WHERE w.type = 'van' AND ($1::uuid IS NULL OR w.id = $1)
        ORDER BY w.is_active DESC, w.code`,
      [id, ...range(from, to)],
    );
  }

  private shape(r: any) {
    const cost = D(r.cost);
    const sales = D(r.sales);
    const km = r.km == null ? null : Number(r.km);
    return {
      ...r,
      cost_pct: sales.isZero() ? null : cost.div(sales).mul(100).toFixed(2),
      cost_per_km: km && km > 0 ? s3(cost.div(km)) : null,
    };
  }

  @Get()
  async list(@Query('from') from?: string, @Query('to') to?: string) {
    return (await this.rows(null, from, to)).map((r) => this.shape(r));
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @Query('from') from?: string, @Query('to') to?: string) {
    const r = (await this.rows(id, from, to))[0];
    if (!r) throw notFound('السيارة');
    const expenses = await q(
      `SELECT e.id, e.number, e.expense_date, e.amount, e.tax_amount, e.payee, e.reference, e.notes, e.odometer, e.attachment_url,
              a.name AS category, a.code AS category_code
         FROM expenses e JOIN accounts a ON a.id = e.account_id
        WHERE e.warehouse_id = $1 AND e.status = 'posted' AND ${EXP_RANGE}
        ORDER BY e.expense_date DESC LIMIT 300`,
      [id, ...range(from, to)],
    );
    // آخر 6 أشهر: تكلفة ومبيعات كل شهر
    const months = await q(
      `SELECT to_char(m, 'YYYY-MM') AS month,
              coalesce((SELECT sum(e.amount) FROM expenses e WHERE e.warehouse_id = $1 AND e.status = 'posted'
                         AND e.expense_date >= m AND e.expense_date < m + interval '1 month'), 0) AS cost,
              coalesce((SELECT sum(i.net_total) FROM invoices i WHERE i.warehouse_id = $1
                         AND i.issued_at >= m AND i.issued_at < m + interval '1 month'), 0) AS sales
         FROM generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m
        ORDER BY m`,
      [id],
    );
    return { vehicle: this.shape(r), expenses, months };
  }

  @Patch(':id')
  @Roles('accountant', 'sales_manager', 'storekeeper')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(vehicleSchema)) b: z.infer<typeof vehicleSchema>) {
    const set = (k: keyof typeof b) => b[k] !== undefined;
    const w = await q1(
      `UPDATE warehouses SET
          vehicle_plate    = CASE WHEN $2 THEN $3 ELSE vehicle_plate END,
          vehicle_make     = CASE WHEN $4 THEN $5 ELSE vehicle_make END,
          vehicle_model    = CASE WHEN $6 THEN $7 ELSE vehicle_model END,
          vehicle_year     = CASE WHEN $8 THEN $9::int ELSE vehicle_year END,
          license_expiry   = CASE WHEN $10 THEN $11::date ELSE license_expiry END,
          insurance_expiry = CASE WHEN $12 THEN $13::date ELSE insurance_expiry END
        WHERE id = $1 AND type = 'van' RETURNING id`,
      [id, set('vehiclePlate'), b.vehiclePlate || null, set('vehicleMake'), b.vehicleMake || null, set('vehicleModel'), b.vehicleModel || null,
        set('vehicleYear'), b.vehicleYear ?? null, set('licenseExpiry'), b.licenseExpiry ?? null, set('insuranceExpiry'), b.insuranceExpiry ?? null],
    );
    if (!w) throw notFound('السيارة');
    await audit('update', 'vehicle', id, b);
    return this.get(id);
  }
}
