import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { ctx, q, q1 } from '../../common/db';
import { AppError } from '../../common/errors';
import { distanceMeters } from '../../common/geo';
import { offlineTime, OFFLINE_MAX_AGE_DAYS, zOccurredAt } from '../../common/offline';
import { zUuid, ZodPipe } from '../../common/zod';
import { PostingService } from '../accounting/posting.service';
import { RETURN_REASONS } from '../sales/returns.service';
import { checkGeofence, lockCustomer, tenant } from '../sales/common';

const NO_SALE_REASONS = ['closed', 'has_stock', 'no_cash', 'owner_absent', 'refused', 'other'] as const;
const visitSchema = z.object({
  clientUuid: zUuid,
  customerId: zUuid,
  reason: z.enum(NO_SALE_REASONS),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  occurredAt: zOccurredAt,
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
       SELECT p.id, p.sku, p.barcode, p.sap_code, p.name, p.category, p.base_unit, tc.rate AS tax_rate, coalesce(s.qty, 0) AS van_qty,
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

  /**
   * كل ما يحتاجه تطبيق المندوب ليعمل بدون إنترنت، في طلب واحد:
   * العملاء وأرصدتهم، الأصناف ووحداتها ومخزون السيارة، الأسعار، إعدادات البيع، وآخر المستندات.
   * التطبيق يحسب الأسعار محلياً بنفس قاعدة priceFor، والخادم يعيد الحساب عند المزامنة.
   */
  @Get('offline-bundle')
  async offlineBundle() {
    const repId = ctx().userId!;
    const [me, company, van] = await Promise.all([
      q1(`SELECT id, username, full_name, max_discount_pct, rep_type FROM users WHERE id = $1`, [repId]),
      q1(`SELECT code, name, tax_number, commercial_reg, address, phone, prices_include_tax, geofence_m, enforce_geofence, return_auto_approve_limit
            FROM tenants WHERE id = app_tenant_id()`),
      q1<{ id: string }>(`SELECT id, name, vehicle_plate FROM warehouses WHERE rep_id = $1 AND type = 'van' AND is_active`, [repId]),
    ]);
    const customers = await q<any>(
      `SELECT c.id, c.code, c.name, c.owner_name, c.phone, c.tax_number, c.address, c.lat, c.lng, c.price_list_id, c.credit_limit,
              c.payment_terms_days, c.visit_days, r.name AS region_name,
              (SELECT coalesce(sum(jl.debit - jl.credit), 0) FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'AR'
                WHERE jl.customer_id = c.id) AS balance,
              (SELECT json_agg(v.outcome) FROM visits v WHERE v.customer_id = c.id AND v.rep_id = $1 AND v.visited_at::date = current_date) AS visits_today
         FROM customers c LEFT JOIN regions r ON r.id = c.region_id
        WHERE c.is_active AND c.assigned_rep_id = $1
        ORDER BY c.name`,
      [repId],
    );
    const products = await q(
      `SELECT p.id, p.sku, p.barcode, p.sap_code, p.name, p.category, p.base_unit, tc.rate AS tax_rate,
              coalesce((SELECT sum(qty) FROM stock_balances sb WHERE sb.warehouse_id = $1 AND sb.product_id = p.id), 0) AS van_qty,
              (SELECT json_agg(json_build_object('unitId', u.id, 'name', u.name, 'factor', u.factor::text, 'isBase', u.is_base, 'barcode', u.barcode)
                       ORDER BY u.factor) FROM product_units u WHERE u.product_id = p.id) AS units
         FROM products p JOIN tax_categories tc ON tc.id = p.tax_category_id
        WHERE p.is_active
        ORDER BY p.category NULLS LAST, p.name`,
      [van?.id ?? null],
    );
    const listIds = [...new Set(customers.map((c) => c.price_list_id).filter(Boolean))];
    const priceLists = await q<{ id: string; is_default: boolean }>(`SELECT id, is_default FROM price_lists WHERE is_default OR id = ANY($1::uuid[])`, [listIds]);
    const prices = await q(
      `SELECT i.price_list_id AS "listId", i.product_id AS "productId", i.unit_id AS "unitId", i.price::text AS price
         FROM price_list_items i WHERE i.price_list_id = ANY($1::uuid[])`,
      [priceLists.map((l) => l.id)],
    );
    const since = `now() - interval '${OFFLINE_MAX_AGE_DAYS * 2} days'`;
    const [invoices, payments, returns, cash, today] = await Promise.all([
      q(`SELECT i.id, i.number, i.client_uuid, i.issued_at, i.customer_id, i.customer_name, i.payment_type, i.total, i.cancelled_at,
                coalesce((SELECT sum(amount) FROM payment_allocations pa WHERE pa.invoice_id = i.id), 0) AS paid
           FROM invoices i WHERE i.rep_id = $1 AND i.issued_at >= ${since} ORDER BY i.issued_at DESC LIMIT 500`, [repId]),
      q(`SELECT p.id, p.number, p.client_uuid, p.received_at, p.customer_id, p.method, p.amount
           FROM payments p WHERE p.rep_id = $1 AND p.received_at >= ${since} ORDER BY p.received_at DESC LIMIT 500`, [repId]),
      q(`SELECT r.id, r.number, r.client_uuid, r.created_at, r.customer_id, r.kind, r.status, r.total, r.refund_method
           FROM returns r WHERE r.rep_id = $1 AND r.created_at >= ${since} ORDER BY r.created_at DESC LIMIT 300`, [repId]),
      this.posting.balance('CASH_REPS', { repId }),
      q1(`SELECT count(*)::int AS invoices, coalesce(sum(total), 0) AS total FROM invoices WHERE rep_id = $1 AND issued_at::date = current_date`, [repId]),
    ]);
    return {
      serverTime: new Date().toISOString(),
      me, company, van: van ?? null, customers, products,
      priceLists: { default: priceLists.find((l) => l.is_default)?.id ?? null, items: prices },
      returnReasons: RETURN_REASONS,
      recent: { invoices, payments, returns },
      cashOnHand: cash.toFixed(3),
      today,
      // العروض السارية وخلال أسبوع (التطبيق يطبّق ما يسري بتاريخ الفاتورة)
      promotions: await q(
        `SELECT id, name, kind, product_id, category, min_qty::text, discount_pct::text, bonus_product_id, bonus_qty::text, starts_on::text, ends_on::text
           FROM promotions WHERE is_active AND ends_on >= current_date - 1 AND starts_on <= current_date + 7 ORDER BY created_at`,
      ),
      orders: await q(
        `SELECT o.id, o.number, o.client_uuid, o.customer_id, o.delivery_date, o.est_total, o.notes, o.created_at, o.status, o.fulfill_from, o.approval_reason,
                (SELECT json_agg(json_build_object('productId', l.product_id, 'unitId', l.unit_id, 'qty', l.qty::text) ORDER BY l.line_no)
                   FROM sales_order_lines l WHERE l.order_id = o.id) AS lines
           FROM sales_orders o WHERE o.rep_id = $1 AND o.status IN ('open', 'pending_approval') ORDER BY o.delivery_date, o.created_at`,
        [repId],
      ),
    };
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
      `INSERT INTO visits(tenant_id, client_uuid, rep_id, customer_id, outcome, no_sale_reason, lat, lng, distance_m, visited_at)
       VALUES (app_tenant_id(), $1, $2, $3, 'no_sale', $4, $5, $6, $7, coalesce($8::timestamptz, now())) RETURNING *`,
      [b.clientUuid, ctx().userId, customer.id, b.reason, b.lat ?? null, b.lng ?? null, geo.distance, offlineTime(b.occurredAt) ?? null],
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
