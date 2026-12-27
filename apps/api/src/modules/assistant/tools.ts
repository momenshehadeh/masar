import type { BetaTool } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { z } from 'zod';
import { VIEW } from '../../common/access';
import { Role } from '../../common/db';
import { zDate } from '../../common/zod';
import { AccountingController } from '../accounting/accounting.controller';
import { PostingService } from '../accounting/posting.service';
import { CatalogController } from '../catalog/catalog.controller';
import { CustomersController } from '../customers/customers.controller';
import { ReportsController } from '../reports/reports.controller';
import { InvoicesService } from '../sales/invoices.service';
import { PaymentsService } from '../sales/payments.service';
import { ReturnsService } from '../sales/returns.service';
import { StockController } from '../stock/stock.controller';
import { StockDocsService } from '../stock/stock-docs.service';
import { StockReportsService } from '../stock/stock-reports.service';

const STAFF: Role[] = ['sales_manager', 'supervisor', 'accountant', 'storekeeper'];
const MAX_ROWS = 60;

export interface Deps {
  invoices: InvoicesService;
  payments: PaymentsService;
  returns: ReturnsService;
  posting: PostingService;
  stockDocs: StockDocsService;
}

interface ToolDef<S extends z.ZodType> {
  name: string;
  description: string;
  input: S;
  /** من يُعرض عليه هذا الأداة؛ المالك يراها كلها. يطابق VIEW في الخادم */
  roles: Role[];
  run: (input: z.infer<S>, d: Deps) => Promise<unknown>;
}

const tool = <S extends z.ZodType>(t: ToolDef<S>) => t;

const range = z.object({
  from: zDate.optional().describe('Start date, inclusive (YYYY-MM-DD)'),
  to: zDate.optional().describe('End date, inclusive (YYYY-MM-DD)'),
});
const uuid = z.string().uuid();

const TOOLS = [
  tool({
    name: 'dashboard_today',
    description: "Today's headline numbers: invoices, sales, cash sales, collections, returns and damages, pending returns, this month's net sales and profit, total receivables, and today's sales per rep.",
    input: z.object({}),
    roles: VIEW.salesReports,
    run: () => new ReportsController().dashboard(),
  }),
  tool({
    name: 'sales_report',
    description: 'Net sales, returns, profit and invoice counts over a date range, grouped by rep, region, customer, day or month. Without dates it covers all time.',
    input: range.extend({ group_by: z.enum(['rep', 'region', 'customer', 'day', 'month']) }),
    roles: VIEW.salesReports,
    run: (i) => new ReportsController().sales(i.group_by, i.from, i.to),
  }),
  tool({
    name: 'product_profitability',
    description: 'Per product: quantity sold, net revenue, returns and damages, cost, profit and margin over a date range.',
    input: range,
    roles: VIEW.salesReports,
    run: (i) => new ReportsController().products(i.from, i.to),
  }),
  tool({
    name: 'receivables_aging',
    description: 'Customers who owe money, with balances split by age (current, 31-60, 61-90, over 90 days) and credit limits.',
    input: z.object({}),
    roles: VIEW.salesReports,
    run: () => new ReportsController().arAging(),
  }),
  tool({
    name: 'find_customers',
    description: 'Search customers by name, code or phone. Returns balance, credit limit, region, assigned rep and visit days. Without a search term it lists all customers.',
    input: z.object({ search: z.string().max(100).optional() }),
    roles: VIEW.sales.filter((r) => r !== 'rep'),
    run: (i) => new CustomersController().list(i.search),
  }),
  tool({
    name: 'customer_statement',
    description: 'Account statement for one customer: every invoice, payment and return with a running balance. Needs the customer id from find_customers.',
    input: range.extend({ customer_id: uuid }),
    roles: VIEW.sales.filter((r) => r !== 'rep'),
    run: (i) => new CustomersController().statement(i.customer_id, i.from, i.to),
  }),
  tool({
    name: 'list_invoices',
    description: 'Sales invoices, newest first, optionally filtered by date range, customer, rep, payment type (cash/credit) or a search on number or customer name.',
    input: range.extend({
      customer_id: uuid.optional(),
      rep_id: uuid.optional(),
      payment_type: z.enum(['cash', 'credit']).optional(),
      search: z.string().max(100).optional(),
      limit: z.number().int().min(1).max(MAX_ROWS).optional(),
    }),
    roles: VIEW.sales.filter((r) => r !== 'rep'),
    run: (i, d) => d.invoices.list({ from: i.from, to: i.to, customerId: i.customer_id, repId: i.rep_id, paymentType: i.payment_type, search: i.search, limit: i.limit ?? 30 }),
  }),
  tool({
    name: 'list_payments',
    description: 'Collections (receipt vouchers) from customers, optionally filtered by date range, customer or rep.',
    input: range.extend({ customer_id: uuid.optional(), rep_id: uuid.optional() }),
    roles: VIEW.sales.filter((r) => r !== 'rep'),
    run: (i, d) => d.payments.list({ from: i.from, to: i.to, customerId: i.customer_id, repId: i.rep_id }),
  }),
  tool({
    name: 'list_returns',
    description: 'Returns and damaged goods, optionally filtered by status (pending/approved/rejected), kind (return/damage) and date range.',
    input: range.extend({ status: z.enum(['pending', 'approved', 'rejected']).optional(), kind: z.enum(['return', 'damage']).optional() }),
    roles: VIEW.returns.filter((r) => r !== 'rep'),
    run: (i, d) => d.returns.list(i),
  }),
  tool({
    name: 'returns_analysis',
    description: 'Approved returns and damages over a date range, broken down by reason, product, customer and rep.',
    input: range,
    roles: VIEW.stockReports,
    run: (i) => new ReportsController().returnsAnalysis(i.from, i.to),
  }),
  tool({
    name: 'search_products',
    description: 'Search products by name, SKU, SAP code or barcode. Returns units, prices per price list, tax and total stock on hand.',
    input: z.object({ search: z.string().max(100).optional() }),
    roles: STAFF,
    run: (i) => new CatalogController().products(i.search, 'true'),
  }),
  tool({
    name: 'list_warehouses',
    description: 'Warehouses and rep vans with their ids, types and assigned reps.',
    input: z.object({}),
    roles: STAFF,
    run: (_, d) => new StockController(d.stockDocs, new StockReportsService()).warehouses(),
  }),
  tool({
    name: 'stock_balances',
    description: 'Quantity on hand per product (and batch), optionally for one warehouse or van. Includes average cost and value.',
    input: z.object({ warehouse_id: uuid.optional() }),
    roles: STAFF,
    run: (i, d) => new StockController(d.stockDocs, new StockReportsService()).balances(i.warehouse_id),
  }),
  tool({
    name: 'expiring_stock',
    description: 'Batches that expire within the given number of days, per warehouse.',
    input: z.object({ days: z.number().int().min(1).max(3650) }),
    roles: STAFF,
    run: (i, d) => new StockController(d.stockDocs, new StockReportsService()).expiring(String(i.days)),
  }),
  tool({
    name: 'van_reconciliation',
    description: "One van's movements for a day: loaded, sold, returned, unloaded and what should remain. Needs the van's warehouse id from list_warehouses.",
    input: z.object({ warehouse_id: uuid, date: zDate.optional() }),
    roles: VIEW.stockReports,
    run: (i) => new ReportsController().vanReconciliation(i.warehouse_id, i.date),
  }),
  tool({
    name: 'income_statement',
    description: 'Income statement (revenue, cost of sales, expenses, net profit) over a date range, from the general ledger.',
    input: range,
    roles: ['accountant'],
    run: (i, d) => new AccountingController(d.posting).incomeStatement(i.from, i.to),
  }),
  tool({
    name: 'balance_sheet',
    description: 'Balance sheet (assets, liabilities, equity) as of a date, from the general ledger.',
    input: z.object({ to: zDate.optional() }),
    roles: ['accountant'],
    run: (i, d) => new AccountingController(d.posting).balanceSheet(i.to),
  }),
  tool({
    name: 'trial_balance',
    description: 'Trial balance per account over a date range.',
    input: range,
    roles: ['accountant'],
    run: (i, d) => new AccountingController(d.posting).trialBalance(i.from, i.to),
  }),
] as ToolDef<z.ZodType>[];

function allowed(t: ToolDef<z.ZodType>, role: Role) {
  return role === 'owner' || t.roles.includes(role);
}

export function toolsFor(role: Role): BetaTool[] {
  return TOOLS.filter((t) => allowed(t, role)).map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: tidy(z.toJSONSchema(t.input, { io: 'input' })) as BetaTool['input_schema'],
  }));
}

/** يحذف ما لا يفيد النموذج: رابط $schema ونمط uuid الطويل (format يكفي) */
function tidy(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(tidy);
  if (!node || typeof node !== 'object') return node;
  const o = node as Record<string, unknown>;
  return Object.fromEntries(Object.entries(o)
    .filter(([k]) => k !== '$schema' && !(k === 'pattern' && o.format === 'uuid'))
    .map(([k, v]) => [k, tidy(v)]));
}

export class ToolError extends Error {}

/** يتحقق من الدور والمدخلات ثم يشغّل الأداة داخل معاملة الشركة الحالية */
export async function runTool(name: string, input: unknown, role: Role, deps: Deps): Promise<string> {
  const t = TOOLS.find((x) => x.name === name);
  if (!t || !allowed(t, role)) throw new ToolError(`Tool ${name} is not available for this user's role`);
  const parsed = t.input.safeParse(input ?? {});
  if (!parsed.success) throw new ToolError(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return compact(await t.run(parsed.data, deps));
}

/** نتائج طويلة تُقصّ حتى لا يمتلئ سياق النموذج؛ النموذج يُبلَّغ بالعدد الكلي */
function compact(v: unknown): string {
  const trim = (x: unknown): unknown => {
    if (Array.isArray(x)) {
      const rows = x.slice(0, MAX_ROWS).map(trim);
      return x.length > MAX_ROWS ? { rows, total_rows: x.length, note: `Only the first ${MAX_ROWS} rows are shown; narrow the query for the rest.` } : rows;
    }
    if (x && typeof x === 'object' && !(x instanceof Date)) {
      return Object.fromEntries(Object.entries(x).map(([k, val]) => [k, trim(val)]));
    }
    return x;
  };
  return JSON.stringify(trim(v));
}
