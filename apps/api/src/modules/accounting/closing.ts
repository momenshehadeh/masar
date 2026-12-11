import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { ctx, q, q1 } from '../../common/db';
import { AppError } from '../../common/errors';
import { D, s3, sum } from '../../common/money';
import { ZodPipe } from '../../common/zod';
import { localDate } from './posting.service';

const zMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'الشهر بصيغة YYYY-MM');
const closeSchema = z.object({ month: zMonth, notes: z.string().max(500).optional().nullable(), acknowledge: z.boolean().optional() });
const reopenSchema = z.object({ month: zMonth, reason: z.string().trim().min(5, 'اكتب سبب إعادة الفتح') });

type Level = 'ok' | 'warn' | 'info';
interface CheckItem { key: string; level: Level; title: string; detail: string; link?: string; items?: Array<{ label: string; amount?: string }> }

const monthStart = (m: string) => `${m}-01`;
/** مبلغ للعرض بفواصل الآلاف */
const n3 = (v: string | number) => Number(s3(D(v))).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const addMonths = (m: string, n: number) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const monthOf = (day: string) => day.slice(0, 7);
const AR_MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
export const monthLabel = (m: string) => `${AR_MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

/**
 * الإقفال الشهري:
 * - شهر مقفل لا يقبل أي قيد بتاريخ داخله (محمي في قاعدة البيانات أيضاً).
 * - الإقفال بالترتيب: الشهر التالي لآخر شهر مقفل، ولا يُقفل الشهر الحالي.
 * - قبل الإقفال قائمة فحص (كاش عند المندوبين، مرتجعات معلقة، فواتير إلكترونية، شيكات مستحقة) وملخص الشهر يُحفظ مع الإقفال.
 * - إعادة الفتح للمالك فقط، لآخر شهر مقفل، وبسبب مكتوب.
 */
@Controller('closing')
@Roles('accountant')
export class ClosingController {
  private async state() {
    const lock = (await q1<{ d: string | null }>(`SELECT books_locked_until(app_tenant_id())::text AS d`))!.d;
    const current = monthOf(localDate(new Date()));
    let next: string;
    if (lock) next = addMonths(monthOf(lock), 1);
    else {
      const first = (await q1<{ d: string | null }>(`SELECT min(entry_date)::date::text AS d FROM journal_entries`))!.d;
      next = first ? monthOf(first) : addMonths(current, -1);
    }
    return { lock, current, next: next < current ? next : null };
  }

  /** ملخص الشهر: الدخل، والنقد والبنوك والذمم في نهايته */
  private async summary(m: string) {
    const from = monthStart(m);
    const to = monthStart(addMonths(m, 1));
    const rows = await q<any>(
      `SELECT a.type, a.system_key, coalesce(sum(jl.credit - jl.debit), 0) AS amount
         FROM accounts a JOIN journal_lines jl ON jl.account_id = a.id JOIN journal_entries je ON je.id = jl.entry_id
        WHERE a.type IN ('revenue', 'expense') AND je.entry_date >= $1::date AND je.entry_date < $2::date
        GROUP BY a.id`,
      [from, to],
    );
    const amt = (k: string) => D(rows.find((r) => r.system_key === k)?.amount ?? 0);
    const netSales = amt('SALES').add(amt('SALES_RETURNS'));
    const cogs = amt('COGS').neg();
    const otherRev = sum(rows.filter((r) => r.type === 'revenue' && !['SALES', 'SALES_RETURNS'].includes(r.system_key)), (r) => D(r.amount));
    const expenses = sum(rows.filter((r) => r.type === 'expense' && r.system_key !== 'COGS'), (r) => D(r.amount).neg());
    const net = netSales.sub(cogs).add(otherRev).sub(expenses);
    const bal = await q1<any>(
      `SELECT coalesce(sum(jl.debit - jl.credit) FILTER (WHERE ma.kind = 'cash' OR a.system_key = 'CASH_REPS'), 0) AS cash,
              coalesce(sum(jl.debit - jl.credit) FILTER (WHERE ma.kind = 'bank'), 0) AS bank,
              coalesce(sum(jl.debit - jl.credit) FILTER (WHERE a.system_key = 'AR'), 0) AS ar,
              coalesce(sum(jl.credit - jl.debit) FILTER (WHERE a.system_key = 'AP'), 0) AS ap
         FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id
         LEFT JOIN money_accounts ma ON ma.account_id = a.id
        WHERE je.entry_date < $1::date`,
      [to],
    );
    const counts = await q1<any>(
      `SELECT (SELECT count(*)::int FROM journal_entries WHERE entry_date >= $1::date AND entry_date < $2::date) AS entries,
              (SELECT count(*)::int FROM invoices WHERE issued_at >= $1::date AND issued_at < $2::date) AS invoices`,
      [from, to],
    );
    return {
      netSales: s3(netSales), cogs: s3(cogs), grossProfit: s3(netSales.sub(cogs)), otherRevenue: s3(otherRev),
      expenses: s3(expenses), netProfit: s3(net),
      cash: s3(D(bal.cash)), bank: s3(D(bal.bank)), receivables: s3(D(bal.ar)), payables: s3(D(bal.ap)),
      entries: counts.entries, invoices: counts.invoices,
    };
  }

  private async checks(m: string): Promise<CheckItem[]> {
    const from = monthStart(m);
    const to = monthStart(addMonths(m, 1));
    const out: CheckItem[] = [];

    const tb = await q1<any>(
      `SELECT coalesce(sum(jl.debit), 0) AS d, coalesce(sum(jl.credit), 0) AS c
         FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id WHERE je.entry_date >= $1::date AND je.entry_date < $2::date`,
      [from, to],
    );
    const balanced = D(tb.d).eq(tb.c);
    out.push({ key: 'balanced', level: balanced ? 'ok' : 'warn', title: 'ميزان المراجعة متوازن', detail: balanced ? `مجموع المدين = مجموع الدائن = ${n3(tb.d)}` : `مدين ${n3(tb.d)} ≠ دائن ${n3(tb.c)}`, link: '/accounting/trial-balance' });

    const reps = await q<any>(
      `SELECT u.full_name, sum(jl.debit - jl.credit) AS b
         FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id JOIN users u ON u.id = jl.rep_id
        WHERE a.system_key = 'CASH_REPS' AND je.entry_date < $1::date
        GROUP BY u.id HAVING sum(jl.debit - jl.credit) <> 0 ORDER BY 2 DESC`,
      [to],
    );
    out.push(reps.length
      ? { key: 'rep_cash', level: 'warn', title: 'كاش عند المندوبين لم يُسلَّم', detail: `${reps.length} مندوب عندهم مبالغ لم تُسوَّ حتى نهاية الشهر`, link: '/settlements', items: reps.map((r) => ({ label: r.full_name, amount: s3(D(r.b)) })) }
      : { key: 'rep_cash', level: 'ok', title: 'كاش المندوبين مُسلَّم بالكامل', detail: 'لا مبالغ معلقة عند المندوبين' });

    const ret = await q1<any>(`SELECT count(*)::int AS n, coalesce(sum(total), 0) AS t FROM returns WHERE status = 'pending' AND created_at < $1::date`, [to]);
    out.push(ret.n
      ? { key: 'returns', level: 'warn', title: 'مرتجعات بانتظار الاعتماد', detail: `${ret.n} مرتجع بقيمة ${n3(ret.t)} لم يُعتمد بعد؛ اعتمادها بعد الإقفال يُسجَّل في الشهر التالي`, link: '/returns' }
      : { key: 'returns', level: 'ok', title: 'لا مرتجعات معلقة', detail: 'كل المرتجعات معتمدة أو مرفوضة' });

    const ei = await q1<any>(
      `SELECT count(*) FILTER (WHERE einvoice_status = 'failed')::int AS failed, count(*) FILTER (WHERE einvoice_status = 'pending')::int AS pending
         FROM invoices WHERE issued_at >= $1::date AND issued_at < $2::date`,
      [from, to],
    );
    out.push(ei.failed || ei.pending
      ? { key: 'einvoice', level: ei.failed ? 'warn' : 'info', title: 'الفوترة الإلكترونية', detail: [ei.failed ? `${ei.failed} فاتورة فشل إرسالها` : '', ei.pending ? `${ei.pending} فاتورة بانتظار الإرسال` : ''].filter(Boolean).join('، '), link: '/invoices' }
      : { key: 'einvoice', level: 'ok', title: 'الفوترة الإلكترونية', detail: 'كل فواتير الشهر مقبولة' });

    const ch = await q1<any>(`SELECT count(*)::int AS n, coalesce(sum(amount), 0) AS t FROM cheques WHERE status = 'pending' AND due_date < $1::date`, [to]);
    out.push(ch.n
      ? { key: 'cheques', level: 'info', title: 'شيكات مستحقة لم تُحصَّل أو تُصرف', detail: `${ch.n} شيك بقيمة ${n3(ch.t)} استحقت حتى نهاية الشهر وما زالت معلّقة`, link: '/cheques' }
      : { key: 'cheques', level: 'ok', title: 'دفتر الشيكات', detail: 'لا شيكات مستحقة معلّقة' });

    const pr = await q1<any>(
      `SELECT (SELECT count(*)::int FROM employees WHERE is_active) AS employees,
              (SELECT status FROM payrolls WHERE period = $1::date) AS status`,
      [from],
    );
    if (pr.employees > 0) {
      out.push(pr.status && pr.status !== 'draft'
        ? { key: 'payroll', level: 'ok', title: 'رواتب الشهر', detail: pr.status === 'paid' ? 'مرحّلة ومدفوعة' : 'مرحّلة (لم تُدفع بعد)' }
        : { key: 'payroll', level: 'warn', title: 'رواتب الشهر لم تُرحَّل', detail: pr.status ? 'المسيّر مسودة؛ رحّله قبل الإقفال حتى تدخل الرواتب في مصاريف الشهر' : 'لم يُعدّ مسيّر رواتب لهذا الشهر', link: '/payroll' });
    }

    return out;
  }

  @Get('periods')
  async periods() {
    const st = await this.state();
    const closes = await q<any>(
      `SELECT to_char(pc.period, 'YYYY-MM') AS month, pc.status, pc.summary, pc.notes, pc.closed_at, cu.full_name AS closed_by_name,
              pc.reopened_at, ru.full_name AS reopened_by_name, pc.reopen_reason
         FROM period_closes pc LEFT JOIN users cu ON cu.id = pc.closed_by LEFT JOIN users ru ON ru.id = pc.reopened_by
        ORDER BY pc.period DESC, pc.closed_at DESC`,
    );
    return { lockedUntil: st.lock, nextToClose: st.next, nextLabel: st.next ? monthLabel(st.next) : null, currentMonth: st.current, history: closes.map((c) => ({ ...c, label: monthLabel(c.month) })) };
  }

  @Get('check')
  async check(@Query('month') month?: string) {
    const st = await this.state();
    const m = month ?? st.next;
    if (!m || !zMonth.safeParse(m).success) throw new AppError('NOTHING_TO_CLOSE', 'لا يوجد شهر جاهز للإقفال (الشهر الحالي لا يُقفل قبل انتهائه)');
    const checks = await this.checks(m);
    const summary = await this.summary(m);
    return { month: m, label: monthLabel(m), canClose: m === st.next, checks, summary };
  }

  @Post('close')
  async close(@Body(new ZodPipe(closeSchema)) b: z.infer<typeof closeSchema>) {
    // قفل يمنع إقفالين متزامنين لنفس الشركة
    await q(`SELECT pg_advisory_xact_lock(hashtext('period_close:' || app_tenant_id()::text))`);
    const st = await this.state();
    if (!st.next) throw new AppError('NOTHING_TO_CLOSE', 'لا يوجد شهر جاهز للإقفال (الشهر الحالي لا يُقفل قبل انتهائه)');
    if (b.month !== st.next) throw new AppError('CLOSE_ORDER', `الإقفال بالترتيب: الشهر التالي للإقفال هو ${monthLabel(st.next)}`);
    const checks = await this.checks(b.month);
    if (checks.some((c) => c.level === 'warn') && !b.acknowledge) {
      throw new AppError('CLOSE_WARNINGS', 'في ملاحظات على هذا الشهر؛ راجعها وأكّد الإقفال', 422, checks.filter((c) => c.level === 'warn'));
    }
    const summary = await this.summary(b.month);
    const r = await q1<any>(
      `INSERT INTO period_closes(tenant_id, period, summary, notes, closed_by) VALUES (app_tenant_id(), $1::date, $2, $3, $4) RETURNING id`,
      [monthStart(b.month), JSON.stringify({ ...summary, warnings: checks.filter((c) => c.level === 'warn').map((c) => c.title) }), b.notes ?? null, ctx().userId],
    );
    await audit('close', 'period', r.id, { month: b.month });
    return { month: b.month, label: monthLabel(b.month), lockedUntil: (await this.state()).lock, summary };
  }

  @Post('reopen')
  @Roles('owner')
  async reopen(@Body(new ZodPipe(reopenSchema)) b: z.infer<typeof reopenSchema>) {
    await q(`SELECT pg_advisory_xact_lock(hashtext('period_close:' || app_tenant_id()::text))`);
    const st = await this.state();
    if (!st.lock || monthOf(st.lock) !== b.month) {
      throw new AppError('REOPEN_ORDER', st.lock ? `يمكن إعادة فتح آخر شهر مقفل فقط (${monthLabel(monthOf(st.lock))})` : 'لا يوجد شهر مقفل');
    }
    const r = await q1<any>(
      `UPDATE period_closes SET status = 'reopened', reopened_at = now(), reopened_by = $2, reopen_reason = $3
        WHERE period = $1::date AND status = 'closed' RETURNING id`,
      [monthStart(b.month), ctx().userId, b.reason],
    );
    await audit('reopen', 'period', r.id, { month: b.month, reason: b.reason });
    return { month: b.month, lockedUntil: (await this.state()).lock };
  }
}
