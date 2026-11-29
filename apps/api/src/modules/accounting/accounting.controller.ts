import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { q, q1 } from '../../common/db';
import { AppError, notFound } from '../../common/errors';
import { D, s3, sum } from '../../common/money';
import { zNonNeg, zUuid, ZodPipe } from '../../common/zod';
import { PostingService } from './posting.service';

const accountSchema = z.object({ code: z.string().min(1), name: z.string().min(1), type: z.enum(['asset', 'liability', 'equity', 'revenue', 'expense']) });
const manualSchema = z.object({
  date: z.string().datetime().optional(),
  description: z.string().min(3),
  lines: z.array(z.object({ accountId: zUuid, debit: zNonNeg.optional(), credit: zNonNeg.optional(), memo: z.string().optional() })).min(2),
});

const range = (from?: string, to?: string) => [from ?? null, to ?? null];
const DATE_FILTER = `($1::date IS NULL OR je.entry_date >= $1::date) AND ($2::date IS NULL OR je.entry_date < $2::date + 1)`;

@Controller('accounting')
@Roles('accountant')
export class AccountingController {
  constructor(private posting: PostingService) {}

  @Get('accounts')
  accounts() {
    return q(
      `SELECT a.*, coalesce(sum(jl.debit), 0) AS debit, coalesce(sum(jl.credit), 0) AS credit, coalesce(sum(jl.debit - jl.credit), 0) AS balance
         FROM accounts a LEFT JOIN journal_lines jl ON jl.account_id = a.id GROUP BY a.id ORDER BY a.code`,
    );
  }

  @Post('accounts')
  async createAccount(@Body(new ZodPipe(accountSchema)) b: z.infer<typeof accountSchema>) {
    const r = await q1(`INSERT INTO accounts(tenant_id, code, name, type) VALUES (app_tenant_id(), $1, $2, $3) RETURNING *`, [b.code, b.name, b.type]);
    await audit('create', 'account', r.id, b);
    return r;
  }

  @Get('journal')
  journal(@Query('from') from?: string, @Query('to') to?: string, @Query('sourceType') sourceType?: string, @Query('accountId') accountId?: string) {
    return q(
      `SELECT je.id, je.number, je.entry_date, je.description, je.source_type, je.source_id, u.full_name AS created_by_name,
              json_agg(json_build_object('account', a.code || ' ' || a.name, 'debit', jl.debit, 'credit', jl.credit) ORDER BY jl.id) AS lines
         FROM journal_entries je JOIN journal_lines jl ON jl.entry_id = je.id JOIN accounts a ON a.id = jl.account_id
         LEFT JOIN users u ON u.id = je.created_by
        WHERE ${DATE_FILTER} AND ($3::text IS NULL OR je.source_type = $3)
          AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM journal_lines x WHERE x.entry_id = je.id AND x.account_id = $4))
        GROUP BY je.id, u.full_name ORDER BY je.entry_date DESC, je.number DESC LIMIT 500`,
      [...range(from, to), sourceType ?? null, accountId ?? null],
    );
  }

  @Get('journal/:id')
  async entry(@Param('id', ParseUUIDPipe) id: string) {
    const e = await q1(`SELECT * FROM journal_entries WHERE id = $1`, [id]);
    if (!e) throw notFound('القيد');
    e.lines = await q(`SELECT jl.*, a.code, a.name FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id WHERE jl.entry_id = $1 ORDER BY jl.id`, [id]);
    return e;
  }

  /** قيد يدوي (مصاريف، رأس مال، تسويات) — الحسابات النظامية للعمليات التلقائية فقط */
  @Post('journal')
  async manual(@Body(new ZodPipe(manualSchema)) b: z.infer<typeof manualSchema>) {
    const ids = b.lines.map((l) => l.accountId);
    const accounts = await q<{ id: string; system_key: string | null }>(`SELECT id, system_key FROM accounts WHERE id = ANY($1::uuid[])`, [ids]);
    if (accounts.length !== new Set(ids).size) throw new AppError('ACCOUNT_INVALID', 'حساب غير موجود');
    const restricted = new Set(['AR', 'INVENTORY', 'CASH_REPS', 'GST_OUTPUT']);
    if (accounts.some((a) => a.system_key && restricted.has(a.system_key))) {
      throw new AppError('SYSTEM_ACCOUNT', 'الذمم والمخزون ونقدية المندوبين وضريبة المخرجات تُحرَّك من المستندات فقط');
    }
    const dr = sum(b.lines, (l) => D(l.debit ?? 0)); const cr = sum(b.lines, (l) => D(l.credit ?? 0));
    if (!dr.eq(cr) || dr.isZero()) throw new AppError('JOURNAL_UNBALANCED', `القيد غير متوازن: مدين ${s3(dr)} دائن ${s3(cr)}`);
    const r = await this.posting.post({
      date: b.date, description: b.description, sourceType: 'manual',
      lines: b.lines.map((l) => ({ account: { id: l.accountId }, debit: l.debit, credit: l.credit, memo: l.memo })),
    });
    await audit('create', 'journal_entry', r!.id, b);
    return this.entry(r!.id);
  }

  @Get('trial-balance')
  async trialBalance(@Query('from') from?: string, @Query('to') to?: string) {
    const rows = await q<any>(
      `SELECT a.id, a.code, a.name, a.type,
              coalesce(sum(jl.debit) FILTER (WHERE ${DATE_FILTER}), 0) AS debit,
              coalesce(sum(jl.credit) FILTER (WHERE ${DATE_FILTER}), 0) AS credit
         FROM accounts a LEFT JOIN journal_lines jl ON jl.account_id = a.id LEFT JOIN journal_entries je ON je.id = jl.entry_id
        GROUP BY a.id ORDER BY a.code`,
      range(from, to),
    );
    const out = rows.map((r) => {
      const bal = D(r.debit).sub(r.credit);
      return { ...r, debit_balance: s3(bal.gt(0) ? bal : 0), credit_balance: s3(bal.lt(0) ? bal.abs() : 0) };
    }).filter((r) => !D(r.debit).isZero() || !D(r.credit).isZero());
    const totals = {
      debit: s3(sum(out, (r) => D(r.debit))), credit: s3(sum(out, (r) => D(r.credit))),
      debit_balance: s3(sum(out, (r) => D(r.debit_balance))), credit_balance: s3(sum(out, (r) => D(r.credit_balance))),
    };
    return { rows: out, totals, balanced: totals.debit === totals.credit };
  }

  @Get('income-statement')
  async incomeStatement(@Query('from') from?: string, @Query('to') to?: string) {
    const rows = await q<any>(
      `SELECT a.code, a.name, a.type, a.system_key, coalesce(sum(jl.credit - jl.debit), 0) AS amount
         FROM accounts a JOIN journal_lines jl ON jl.account_id = a.id JOIN journal_entries je ON je.id = jl.entry_id
        WHERE a.type IN ('revenue', 'expense') AND ${DATE_FILTER}
        GROUP BY a.id ORDER BY a.code`,
      range(from, to),
    );
    const amt = (k: string) => D(rows.find((r) => r.system_key === k)?.amount ?? 0);
    const sales = amt('SALES');
    const returns = amt('SALES_RETURNS'); // سالب
    const netSales = sales.add(returns);
    const cogs = amt('COGS').neg();
    const gross = netSales.sub(cogs);
    const otherRev = sum(rows.filter((r) => r.type === 'revenue' && !['SALES', 'SALES_RETURNS'].includes(r.system_key)), (r) => D(r.amount));
    const expenses = rows.filter((r) => r.type === 'expense' && r.system_key !== 'COGS').map((r) => ({ code: r.code, name: r.name, amount: s3(D(r.amount).neg()) }));
    const totalExp = sum(expenses, (e) => D(e.amount));
    const net = gross.add(otherRev).sub(totalExp);
    return {
      sales: s3(sales), returns: s3(returns.neg()), netSales: s3(netSales), cogs: s3(cogs), grossProfit: s3(gross),
      grossMarginPct: netSales.isZero() ? '0.00' : gross.div(netSales).mul(100).toFixed(2),
      otherRevenue: s3(otherRev), expenses, totalExpenses: s3(totalExp), netProfit: s3(net),
    };
  }

  @Get('balance-sheet')
  async balanceSheet(@Query('to') to?: string) {
    const rows = await q<any>(
      `SELECT a.code, a.name, a.type, coalesce(sum(jl.debit - jl.credit), 0) AS balance
         FROM accounts a JOIN journal_lines jl ON jl.account_id = a.id JOIN journal_entries je ON je.id = jl.entry_id
        WHERE ($1::date IS NULL OR je.entry_date < $1::date + 1)
        GROUP BY a.id ORDER BY a.code`,
      [to ?? null],
    );
    const pick = (t: string, sign: 1 | -1) => rows.filter((r) => r.type === t).map((r) => ({ code: r.code, name: r.name, amount: s3(D(r.balance).mul(sign)) }));
    const assets = pick('asset', 1); const liabilities = pick('liability', -1); const equity = pick('equity', -1);
    const profit = sum(rows.filter((r) => r.type === 'revenue' || r.type === 'expense'), (r) => D(r.balance)).neg();
    const tA = sum(assets, (x) => D(x.amount)); const tL = sum(liabilities, (x) => D(x.amount)); const tE = sum(equity, (x) => D(x.amount)).add(profit);
    return {
      assets, liabilities, equity, currentProfit: s3(profit),
      totals: { assets: s3(tA), liabilities: s3(tL), equity: s3(tE), liabilitiesAndEquity: s3(tL.add(tE)) },
      balanced: tA.eq(tL.add(tE)),
    };
  }

  /** تقرير ضريبة المبيعات للفترة: المخرجات − المدخلات */
  @Get('tax-report')
  async taxReport(@Query('from') from?: string, @Query('to') to?: string) {
    const byRate = await q(
      `SELECT x.tax_category_code, x.tax_rate, sum(x.net) AS taxable, sum(x.tax) AS tax FROM (
         SELECT il.tax_category_code, il.tax_rate, il.net, il.tax_amount AS tax FROM invoice_lines il JOIN invoices i ON i.id = il.invoice_id
          WHERE ($1::date IS NULL OR i.issued_at >= $1::date) AND ($2::date IS NULL OR i.issued_at < $2::date + 1)
         UNION ALL
         SELECT rl.tax_category_code, rl.tax_rate, -rl.net, -rl.tax_amount FROM return_lines rl JOIN returns r ON r.id = rl.return_id
          WHERE r.status = 'approved' AND ($1::date IS NULL OR r.decided_at >= $1::date) AND ($2::date IS NULL OR r.decided_at < $2::date + 1)
       ) x GROUP BY x.tax_category_code, x.tax_rate ORDER BY x.tax_rate DESC`,
      range(from, to),
    );
    const output = sum(byRate as any[], (r: any) => D(r.tax));
    const input = await q1<{ t: string }>(
      `SELECT coalesce(sum(input_tax), 0) AS t FROM stock_documents WHERE type = 'receipt' AND ($1::date IS NULL OR doc_date >= $1::date) AND ($2::date IS NULL OR doc_date < $2::date + 1)`,
      range(from, to),
    );
    return { byRate, outputTax: s3(output), inputTax: s3(input!.t), netPayable: s3(output.sub(input!.t)) };
  }
}
