import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { ctx, q, q1 } from '../../common/db';
import { AppError } from '../../common/errors';
import { distanceMeters } from '../../common/geo';
import { zUuid, ZodPipe } from '../../common/zod';
import { PostingService } from '../accounting/posting.service';
import { checkGeofence, lockCustomer, tenant } from '../sales/common';

const NO_SALE_REASONS = ['closed', 'has_stock', 'no_cash', 'owner_absent', 'refused', 'other'] as const;
const visitSchema = z.object({
  clientUuid: zUuid,
  customerId: zUuid,
  reason: z.enum(NO_SALE_REASONS),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
});

/** واجهات تطبيق المندوب */
@Controller('rep')
@Roles('rep')
export class RepController {
  constructor(private posting: PostingService) {}

  /** خط سير اليوم: عملاء يوم الزيارة مرتّبين بأقرب مسار من موقع المندوب */
  @Get('today')
  async today(@Query('lat') latQ?: string, @Query('lng') lngQ?: string) {
    const repId = ctx().userId!;
    const van = await q1(`SELECT id, name, vehicle_plate FROM warehouses WHERE rep_id = $1 AND type = 'van'`, [repId]);
    const customers = await q<any>(
      `SELECT c.id, c.code, c.name, c.owner_name, c.phone, c.address, c.lat, c.lng, c.credit_limit, r.name AS region_name,
              (SELECT coalesce(sum(jl.debit - jl.credit), 0) FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'AR' WHERE jl.customer_id = c.id) AS balance,
              (SELECT json_agg(v.outcome) FROM visits v WHERE v.customer_id = c.id AND v.rep_id = $1 AND v.visited_at::date = current_date) AS visits_today,
              extract(dow FROM current_date)::int = ANY(c.visit_days) AS planned_today
         FROM customers c LEFT JOIN regions r ON r.id = c.region_id
        WHERE c.is_active AND c.assigned_rep_id = $1
        ORDER BY c.name`,
      [repId],
    );
    const planned = customers.filter((c) => c.planned_today);
    const lat = latQ ? Number(latQ) : null; const lng = lngQ ? Number(lngQ) : null;
    const route = lat != null && lng != null ? nearestNeighbour(planned, lat, lng) : planned;
    const cash = await this.posting.balance('CASH_REPS', { repId });
    const sales = await q1(
      `SELECT count(*) AS invoices, coalesce(sum(total), 0) AS total, coalesce(sum(total) FILTER (WHERE payment_type = 'cash'), 0) AS cash_total
         FROM invoices WHERE rep_id = $1 AND issued_at::date = current_date`,
      [repId],
    );
    return {
      van, cashOnHand: cash.toFixed(3), sales,
      route: route.map((c, i) => ({ ...c, order: i + 1, visited: !!c.visits_today })),
      otherCustomers: customers.filter((c) => !c.planned_today).length,
    };
  }

  /** الأصناف المتاحة في السيارة بأسعار هذا العميل */
  @Get('catalog')
  async catalog(@Query('customerId') customerId?: string) {
    const repId = ctx().userId!;
    let priceListId: string | null = null;
    if (customerId) {
      const c = await q1<{ price_list_id: string | null }>(`SELECT price_list_id FROM customers WHERE id = $1`, [customerId]);
      if (!c) throw new AppError('NOT_FOUND', 'العميل غير موجود', 404);
      priceListId = c.price_list_id;
    }
    return q(
      `WITH van AS (SELECT id FROM warehouses WHERE rep_id = $1 AND type = 'van'),
            stock AS (SELECT product_id, sum(qty) AS qty FROM stock_balances WHERE warehouse_id = (SELECT id FROM van) GROUP BY product_id),
            lists AS (SELECT id, 1 AS pri FROM price_lists WHERE id = $2 UNION ALL SELECT id, 2 FROM price_lists WHERE is_default)
       SELECT p.id, p.sku, p.barcode, p.name, p.category, p.base_unit, tc.rate AS tax_rate, coalesce(s.qty, 0) AS van_qty,
              (SELECT json_agg(json_build_object(
                  'unitId', u.id, 'name', u.name, 'factor', u.factor::text, 'isBase', u.is_base,
                  'price', (SELECT price FROM (
                      SELECT i.price, l.pri, 0 AS fb FROM price_list_items i JOIN lists l ON l.id = i.price_list_id WHERE i.unit_id = u.id
                      UNION ALL
                      SELECT round(i.price * u.factor, 3), l.pri, 1 FROM price_list_items i JOIN lists l ON l.id = i.price_list_id
                        JOIN product_units bu ON bu.id = i.unit_id AND bu.is_base WHERE i.product_id = p.id
                    ) x ORDER BY fb, pri LIMIT 1)::text
                ) ORDER BY u.factor) FROM product_units u WHERE u.product_id = p.id) AS units
         FROM products p JOIN tax_categories tc ON tc.id = p.tax_category_id LEFT JOIN stock s ON s.product_id = p.id
        WHERE p.is_active
        ORDER BY (coalesce(s.qty, 0) > 0) DESC, p.category NULLS LAST, p.name`,
      [repId, priceListId],
    );
  }

  /** زيارة بدون بيع مع السبب */
  @Post('visits')
  async noSale(@Body(new ZodPipe(visitSchema)) b: z.infer<typeof visitSchema>) {
    const existing = await q1(`SELECT * FROM visits WHERE client_uuid = $1`, [b.clientUuid]);
    if (existing) return existing;
    const t = await tenant();
    const customer = await lockCustomer(b.customerId);
    const geo = checkGeofence({ ...t, enforce_geofence: false }, customer, b.lat, b.lng);
    const v = await q1(
      `INSERT INTO visits(tenant_id, client_uuid, rep_id, customer_id, outcome, no_sale_reason, lat, lng, distance_m)
       VALUES (app_tenant_id(), $1, $2, $3, 'no_sale', $4, $5, $6, $7) RETURNING *`,
      [b.clientUuid, ctx().userId, customer.id, b.reason, b.lat ?? null, b.lng ?? null, geo.distance],
    );
    await audit('create', 'visit', v.id, { outcome: 'no_sale', reason: b.reason });
    return v;
  }
}

/** ترتيب تقريبي لأقصر مسار: كل مرة أقرب عميل غير مزار */
function nearestNeighbour<T extends { lat: string | null; lng: string | null }>(items: T[], lat: number, lng: number): T[] {
  const withLoc = items.filter((c) => c.lat != null && c.lng != null);
  const noLoc = items.filter((c) => c.lat == null || c.lng == null);
  const out: T[] = [];
  let cur = { lat, lng };
  const left = [...withLoc];
  while (left.length) {
    let bi = 0; let bd = Infinity;
    left.forEach((c, i) => {
      const d = distanceMeters(cur.lat, cur.lng, Number(c.lat), Number(c.lng));
      if (d < bd) { bd = d; bi = i; }
    });
    const [n] = left.splice(bi, 1);
    out.push(n);
    cur = { lat: Number(n.lat), lng: Number(n.lng) };
  }
  return [...out, ...noLoc];
}
