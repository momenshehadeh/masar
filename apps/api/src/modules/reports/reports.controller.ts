import { Controller, Get, ParseUUIDPipe, Query } from '@nestjs/common';
import { VIEW } from '../../common/access';
import { Roles } from '../../common/auth';
import { q, q1 } from '../../common/db';
import { AppError } from '../../common/errors';

const INV_RANGE = `($1::date IS NULL OR i.issued_at >= $1::date) AND ($2::date IS NULL OR i.issued_at < $2::date + 1)`;
const RET_RANGE = `r.status = 'approved' AND ($1::date IS NULL OR r.decided_at >= $1::date) AND ($2::date IS NULL OR r.decided_at < $2::date + 1)`;

/**
 * التقارير. صافي ربح الصنف =
 *   صافي المبيعات − صافي المرتجعات والتوالف − تكلفة المبيعات + تكلفة المرتجعات الصالحة (التي عادت للمخزون)
 * وهو يطابق مجمل الربح في قائمة الدخل بعد خسائر التوالف.
 */
@Controller('reports')
@Roles(...VIEW.salesReports)
export class ReportsController {
  @Get('dashboard')
  async dashboard() {
    const today = await q1(
      `SELECT count(*) AS invoices, coalesce(sum(total), 0) AS total, coalesce(sum(net_total), 0) AS net,
              coalesce(sum(net_total - cost_total), 0) AS gross_profit, count(DISTINCT customer_id) AS customers,
              coalesce(sum(total) FILTER (WHERE payment_type = 'cash'), 0) AS cash_sales
         FROM invoices WHERE issued_at::date = current_date`,
    );
    const collections = await q1(`SELECT coalesce(sum(amount), 0) AS total FROM payments WHERE received_at::date = current_date`);
    const returnsToday = await q1(
      `SELECT coalesce(sum(total) FILTER (WHERE kind = 'return'), 0) AS returns, coalesce(sum(total) FILTER (WHERE kind = 'damage'), 0) AS damages
         FROM returns WHERE status = 'approved' AND decided_at::date = current_date`,
    );
    const pending = await q1(`SELECT count(*) AS count, coalesce(sum(total), 0) AS total FROM returns WHERE status = 'pending'`);
    const month = await q1(
      `WITH s AS (SELECT coalesce(sum(net_total), 0) AS net, coalesce(sum(cost_total), 0) AS cost FROM invoices WHERE issued_at >= date_trunc('month', current_date)),
            r AS (SELECT coalesce(sum(net_total), 0) AS net, coalesce(sum(cost_total) FILTER (WHERE kind = 'return'), 0) AS cost
                    FROM returns WHERE status = 'approved' AND decided_at >= date_trunc('month', current_date))
       SELECT s.net - r.net AS net_sales, s.net - r.net - s.cost + r.cost AS profit FROM s, r`,
    );
    const ar = await q1(
      `SELECT coalesce(sum(jl.debit - jl.credit), 0) AS total FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'AR'`,
    );
    const cashWithReps = await q1(
      `SELECT coalesce(sum(jl.debit - jl.credit), 0) AS total FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'CASH_REPS'`,
    );
    const trend = await q(
      `SELECT d::date AS day, coalesce(s.net, 0) AS net, coalesce(s.profit, 0) AS profit, coalesce(s.count, 0) AS invoices
         FROM generate_series(current_date - 29, current_date, '1 day') d
         LEFT JOIN (SELECT issued_at::date AS day, sum(net_total) AS net, sum(net_total - cost_total) AS profit, count(*) AS count
                      FROM invoices WHERE issued_at >= current_date - 29 GROUP BY 1) s ON s.day = d::date
        ORDER BY d`,
    );
    const reps = await q(
      `SELECT u.id, u.full_name, count(i.id) AS invoices, coalesce(sum(i.net_total), 0) AS net, coalesce(sum(i.net_total - i.cost_total), 0) AS profit,
              (SELECT count(*) FROM visits v WHERE v.rep_id = u.id AND v.visited_at::date = current_date) AS visits
         FROM users u LEFT JOIN invoices i ON i.rep_id = u.id AND i.issued_at::date = current_date
        WHERE u.role = 'rep' AND u.is_active GROUP BY u.id ORDER BY net DESC`,
    );
    const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
    const products = await this.products(firstOfMonth, undefined);
    return {
      today: { ...today, collections: collections!.total, returns: returnsToday!.returns, damages: returnsToday!.damages },
      pendingReturns: pending, month, arOutstanding: ar!.total, cashWithReps: cashWithReps!.total, trend, reps,
      topProfit: products.slice(0, 5),
      leastProfit: [...products].filter((p: any) => Number(p.qty_sold) > 0).sort((a: any, b: any) => Number(a.profit) - Number(b.profit)).slice(0, 5),
      topPulled: [...products].sort((a: any, b: any) => Number(b.qty_sold) - Number(a.qty_sold)).slice(0, 5),
    };
  }

  /** ربحية الأصناف: الأعلى والأقل ربحاً والأكثر سحباً */
  @Get('products')
  products(@Query('from') from?: string, @Query('to') to?: string) {
    return q(
      `WITH s AS (
         SELECT il.product_id, sum(il.base_qty) AS qty, sum(il.net) AS net, sum(il.cost_amount) AS cost, count(DISTINCT i.customer_id) AS customers
           FROM invoice_lines il JOIN invoices i ON i.id = il.invoice_id WHERE ${INV_RANGE} GROUP BY il.product_id
       ), r AS (
         SELECT rl.product_id,
                sum(rl.base_qty) FILTER (WHERE r.kind = 'return') AS ret_qty, sum(rl.net) FILTER (WHERE r.kind = 'return') AS ret_net,
                sum(round(rl.base_qty * rl.unit_cost, 3)) FILTER (WHERE r.kind = 'return') AS ret_cost,
                sum(rl.base_qty) FILTER (WHERE r.kind = 'damage') AS dmg_qty, sum(rl.net) FILTER (WHERE r.kind = 'damage') AS dmg_net,
                sum(round(rl.base_qty * rl.unit_cost, 3)) FILTER (WHERE r.kind = 'damage') AS dmg_cost
           FROM return_lines rl JOIN returns r ON r.id = rl.return_id WHERE ${RET_RANGE} GROUP BY rl.product_id
       )
       SELECT p.id, p.sku, p.name, p.category, p.base_unit,
              coalesce(s.qty, 0) AS qty_sold, coalesce(s.net, 0) AS sales_net, coalesce(s.cost, 0) AS sales_cost, coalesce(s.customers, 0) AS customers,
              coalesce(r.ret_qty, 0) AS returned_qty, coalesce(r.ret_net, 0) AS returned_net,
              coalesce(r.dmg_qty, 0) AS damaged_qty, coalesce(r.dmg_net, 0) AS damaged_net, coalesce(r.dmg_cost, 0) AS damage_loss,
              coalesce(s.net, 0) - coalesce(r.ret_net, 0) - coalesce(r.dmg_net, 0) AS net_revenue,
              coalesce(s.net, 0) - coalesce(r.ret_net, 0) - coalesce(r.dmg_net, 0) - coalesce(s.cost, 0) + coalesce(r.ret_cost, 0) AS profit,
              CASE WHEN coalesce(s.net, 0) - coalesce(r.ret_net, 0) - coalesce(r.dmg_net, 0) = 0 THEN 0
                   ELSE round((coalesce(s.net, 0) - coalesce(r.ret_net, 0) - coalesce(r.dmg_net, 0) - coalesce(s.cost, 0) + coalesce(r.ret_cost, 0)) * 100
                        / (coalesce(s.net, 0) - coalesce(r.ret_net, 0) - coalesce(r.dmg_net, 0)), 2) END AS margin_pct,
              CASE WHEN coalesce(s.qty, 0) = 0 THEN 0 ELSE round((coalesce(r.ret_qty, 0) + coalesce(r.dmg_qty, 0)) * 100 / s.qty, 2) END AS return_rate_pct
         FROM products p LEFT JOIN s ON s.product_id = p.id LEFT JOIN r ON r.product_id = p.id
        WHERE s.product_id IS NOT NULL OR r.product_id IS NOT NULL
        ORDER BY profit DESC`,
      [from ?? null, to ?? null],
    );
  }

  /** المبيعات مجمّعة حسب: المندوب، المنطقة، العميل، اليوم، الفئة */
  @Get('sales')
  sales(@Query('groupBy') groupBy = 'rep', @Query('from') from?: string, @Query('to') to?: string) {
    const groups: Record<string, { key: string; label: string; join: string }> = {
      rep: { key: 'i.rep_id::text', label: 'u.full_name', join: 'JOIN users u ON u.id = i.rep_id' },
      region: { key: `coalesce(c.region_id::text, '-')`, label: `coalesce(rg.name, 'بدون منطقة')`, join: 'JOIN customers c ON c.id = i.customer_id LEFT JOIN regions rg ON rg.id = c.region_id' },
      customer: { key: 'i.customer_id::text', label: 'i.customer_name', join: '' },
      day: { key: `to_char(i.issued_at, 'YYYY-MM-DD')`, label: `to_char(i.issued_at, 'YYYY-MM-DD')`, join: '' },
      month: { key: `to_char(i.issued_at, 'YYYY-MM')`, label: `to_char(i.issued_at, 'YYYY-MM')`, join: '' },
    };
    const g = Object.hasOwn(groups, groupBy) ? groups[groupBy] : undefined;
    if (!g) throw new AppError('VALIDATION', 'groupBy غير مدعوم');
    // المرتجعات تُربط بنفس المفتاح عبر جدول returns بنفس الأعمدة (rep_id, customer_id, التاريخ)
    const rg = { ...g, key: g.key.replace(/i\./g, 'r.').replace(/issued_at/g, 'decided_at'), label: g.label.replace(/i\./g, 'r.').replace(/issued_at/g, 'decided_at'),
      join: g.join.replace(/i\./g, 'r.') };
    return q(
      `WITH s AS (
         SELECT ${g.key} AS key, ${g.label} AS label, count(*) AS invoices, count(DISTINCT i.customer_id) AS customers,
                sum(i.net_total) AS net, sum(i.tax_total) AS tax, sum(i.total) AS total, sum(i.cost_total) AS cost
           FROM invoices i ${g.join} WHERE ${INV_RANGE} GROUP BY 1, 2
       ), r AS (
         SELECT ${rg.key} AS key, ${rg.label} AS label, sum(r.net_total) AS ret_net, sum(r.cost_total) FILTER (WHERE r.kind = 'return') AS ret_cost
           FROM returns r ${rg.join} WHERE ${RET_RANGE} GROUP BY 1, 2
       )
       SELECT coalesce(s.key, r.key) AS key, coalesce(s.label, r.label) AS label, coalesce(s.invoices, 0) AS invoices, coalesce(s.customers, 0) AS customers,
              coalesce(s.net, 0) AS net, coalesce(s.tax, 0) AS tax, coalesce(s.total, 0) AS total, coalesce(r.ret_net, 0) AS returns_net,
              coalesce(s.net, 0) - coalesce(r.ret_net, 0) - coalesce(s.cost, 0) + coalesce(r.ret_cost, 0) AS profit
         FROM s FULL JOIN r ON r.key = s.key
        ORDER BY ${groupBy === 'day' || groupBy === 'month' ? 'key' : 'net DESC'}`,
      [from ?? null, to ?? null],
    );
  }

  /** أعمار الذمم */
  @Get('ar-aging')
  async arAging() {
    const rows = await q<any>(
      `WITH open AS (
         SELECT i.customer_id, i.due_date, i.total - coalesce((SELECT sum(amount) FROM payment_allocations pa WHERE pa.invoice_id = i.id), 0) AS outstanding
           FROM invoices i WHERE i.payment_type = 'credit' AND i.cancelled_at IS NULL
       ), bal AS (
         SELECT jl.customer_id, sum(jl.debit - jl.credit) AS balance FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'AR'
          WHERE jl.customer_id IS NOT NULL GROUP BY jl.customer_id
       )
       SELECT c.id, c.code, c.name, c.credit_limit, u.full_name AS rep_name, coalesce(b.balance, 0) AS balance,
              coalesce(sum(o.outstanding) FILTER (WHERE current_date - o.due_date <= 0), 0) AS not_due,
              coalesce(sum(o.outstanding) FILTER (WHERE current_date - o.due_date BETWEEN 1 AND 30), 0) AS d1_30,
              coalesce(sum(o.outstanding) FILTER (WHERE current_date - o.due_date BETWEEN 31 AND 60), 0) AS d31_60,
              coalesce(sum(o.outstanding) FILTER (WHERE current_date - o.due_date BETWEEN 61 AND 90), 0) AS d61_90,
              coalesce(sum(o.outstanding) FILTER (WHERE current_date - o.due_date > 90), 0) AS d90_plus,
              coalesce(sum(o.outstanding), 0) AS invoices_outstanding
         FROM customers c LEFT JOIN open o ON o.customer_id = c.id AND o.outstanding > 0 LEFT JOIN bal b ON b.customer_id = c.id
         LEFT JOIN users u ON u.id = c.assigned_rep_id
        GROUP BY c.id, u.full_name, b.balance
       HAVING coalesce(b.balance, 0) <> 0 OR coalesce(sum(o.outstanding), 0) <> 0
        ORDER BY balance DESC`,
    );
    // الأرصدة الدائنة غير الموزعة (إشعارات دائنة/دفعات زائدة) = الرصيد − المتبقي على الفواتير
    return rows.map((r) => ({ ...r, unapplied_credits: (Number(r.balance) - Number(r.invoices_outstanding)).toFixed(3) }));
  }

  /** مطابقة السيارة ليوم: الافتتاحي + المحمّل − المباع + المرتجع − المفرّغ = الختامي */
  @Get('van-reconciliation')
  @Roles(...VIEW.stockReports)
  async vanReconciliation(@Query('warehouseId', ParseUUIDPipe) warehouseId: string, @Query('date') date?: string) {
    const d = date ?? new Date().toISOString().slice(0, 10);
    const rows = await q(
      `WITH m AS (
         SELECT product_id, created_at::date < $2::date AS before, doc_type, qty FROM stock_movements
          WHERE warehouse_id = $1 AND created_at < $2::date + 1
       )
       SELECT p.sku, p.name AS product_name, p.base_unit,
              coalesce(sum(qty) FILTER (WHERE before), 0) AS opening,
              coalesce(sum(qty) FILTER (WHERE NOT before AND doc_type = 'load'), 0) AS loaded,
              coalesce(-sum(qty) FILTER (WHERE NOT before AND doc_type = 'invoice'), 0) AS sold,
              coalesce(sum(qty) FILTER (WHERE NOT before AND doc_type = 'return'), 0) AS returned,
              coalesce(-sum(qty) FILTER (WHERE NOT before AND doc_type = 'unload'), 0) AS unloaded,
              coalesce(sum(qty) FILTER (WHERE NOT before AND doc_type NOT IN ('load', 'invoice', 'return', 'unload')), 0) AS other,
              coalesce(sum(qty), 0) AS closing
         FROM m JOIN products p ON p.id = m.product_id
        GROUP BY p.id HAVING coalesce(sum(qty), 0) <> 0 OR bool_or(NOT before)
        ORDER BY p.name`,
      [warehouseId, d],
    );
    const current = await q<{ product_id: string; qty: string }>(`SELECT product_id, sum(qty) AS qty FROM stock_balances WHERE warehouse_id = $1 GROUP BY product_id`, [warehouseId]);
    return { warehouseId, date: d, rows, currentBalanceProducts: current.length };
  }

  /** تحليل المرتجعات والتوالف حسب السبب والصنف والمندوب */
  @Get('returns-analysis')
  @Roles(...VIEW.stockReports)
  async returnsAnalysis(@Query('from') from?: string, @Query('to') to?: string) {
    const p = [from ?? null, to ?? null];
    const byReason = await q(
      `SELECT r.kind, rl.reason_code, count(DISTINCT r.id) AS documents, sum(rl.base_qty) AS qty, sum(rl.net) AS net, sum(round(rl.base_qty * rl.unit_cost, 3)) AS cost
         FROM return_lines rl JOIN returns r ON r.id = rl.return_id WHERE ${RET_RANGE} GROUP BY 1, 2 ORDER BY net DESC`, p);
    const byRep = await q(
      `WITH s AS (SELECT rep_id, sum(net_total) AS sales FROM invoices i WHERE ${INV_RANGE} GROUP BY rep_id)
       SELECT u.full_name, sum(r.net_total) FILTER (WHERE r.kind = 'return') AS returns, sum(r.net_total) FILTER (WHERE r.kind = 'damage') AS damages,
              s.sales, CASE WHEN coalesce(s.sales, 0) = 0 THEN NULL ELSE round(sum(r.net_total) * 100 / s.sales, 2) END AS pct_of_sales
         FROM returns r JOIN users u ON u.id = r.rep_id LEFT JOIN s ON s.rep_id = r.rep_id WHERE ${RET_RANGE}
        GROUP BY u.full_name, s.sales ORDER BY pct_of_sales DESC NULLS LAST`, p);
    return { byReason, byRep };
  }
}
