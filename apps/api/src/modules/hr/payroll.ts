import { Body, Controller, Delete, Get, Injectable, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { ctx, q, q1 } from '../../common/db';
import { AppError, notFound } from '../../common/errors';
import { D, Decimal, r3, s3, sum } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { zDate, zNonNeg, zPos, zUuid, ZodPipe } from '../../common/zod';
import { monthLabel } from '../accounting/closing';
import { localDate, PostingService } from '../accounting/posting.service';
import { moneyAccount } from '../finance/finance.service';

/** نسب الضمان الاجتماعي في الأردن: 7.5% على الموظف و14.25% على صاحب العمل، من الراتب الخاضع (الأساسي + العلاوات الثابتة) */
export const SSC_EMPLOYEE_RATE = '7.50';
export const SSC_EMPLOYER_RATE = '14.25';

const zMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'الشهر بصيغة YYYY-MM');
const opt = (s: z.ZodTypeAny) => s.nullable().optional();

const employeeSchema = z.object({
  code: z.string().trim().min(1),
  fullName: z.string().trim().min(2),
  userId: opt(zUuid),
  jobTitle: opt(z.string().trim().max(80)),
  phone: opt(z.string().trim().max(30)),
  nationalId: opt(z.string().trim().max(30)),
  hireDate: opt(zDate),
  basicSalary: zNonNeg,
  allowances: zNonNeg.optional(),
  sscEnrolled: z.boolean().optional(),
  sscNumber: opt(z.string().trim().max(30)),
  commissionPct: z.number().min(0).max(100).optional(),
  incomeTax: zNonNeg.optional(),
  bankName: opt(z.string().trim().max(80)),
  iban: opt(z.string().trim().max(40)),
  isActive: z.boolean().optional(),
});
const advanceSchema = z.object({ employeeId: zUuid, amount: zPos, moneyAccountId: zUuid, notes: opt(z.string().max(300)), date: z.string().datetime().optional() });
const lineSchema = z.object({
  commission: zNonNeg.optional(), additions: zNonNeg.optional(), deductions: zNonNeg.optional(),
  advanceDeduction: zNonNeg.optional(), incomeTax: zNonNeg.optional(), notes: opt(z.string().max(300)),
});
const paySchema = z.object({ moneyAccountId: zUuid, date: z.string().datetime().optional() });

const monthStart = (m: string) => `${m}-01`;
const nextMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};

interface Calc {
  basic: Decimal; allowances: Decimal; commission: Decimal; additions: Decimal; deductions: Decimal; advance: Decimal;
  incomeTax: Decimal; sscEnrolled: boolean; empRate: Decimal; erRate: Decimal;
}

/** حساب سطر الراتب: الإجمالي، الضمان (موظف وشركة)، الصافي */
export function calcLine(c: Calc) {
  const gross = r3(c.basic.add(c.allowances).add(c.commission).add(c.additions));
  const sscBase = c.sscEnrolled ? r3(c.basic.add(c.allowances)) : D(0);
  const sscEmployee = r3(sscBase.mul(c.empRate).div(100));
  const sscEmployer = r3(sscBase.mul(c.erRate).div(100));
  const net = r3(gross.sub(sscEmployee).sub(c.incomeTax).sub(c.deductions).sub(c.advance));
  return { gross, sscBase, sscEmployee, sscEmployer, net };
}

@Injectable()
export class PayrollService {
  constructor(private posting: PostingService) {}

  /** رصيد السلف المتبقي على الموظف (الممنوح − المخصوم في مسيّرات مرحّلة) */
  async advanceBalance(employeeId: string, excludePayrollId?: string) {
    const r = await q1<{ b: string }>(
      `SELECT (SELECT coalesce(sum(amount), 0) FROM employee_advances WHERE employee_id = $1)
            - (SELECT coalesce(sum(pl.advance_deduction), 0) FROM payroll_lines pl JOIN payrolls p ON p.id = pl.payroll_id
                WHERE pl.employee_id = $1 AND p.status <> 'draft' AND p.id IS DISTINCT FROM $2::uuid) AS b`,
      [employeeId, excludePayrollId ?? null],
    );
    return D(r!.b);
  }

  /** صافي مبيعات المندوب في الشهر (الفواتير − المرتجعات المعتمدة) أساس العمولة */
  async repSales(userId: string, m: string) {
    const r = await q1<{ s: string }>(
      `SELECT (SELECT coalesce(sum(net_total), 0) FROM invoices WHERE rep_id = $1 AND issued_at >= $2::date AND issued_at < $3::date)
            - (SELECT coalesce(sum(net_total), 0) FROM returns WHERE rep_id = $1 AND kind = 'return' AND status = 'approved'
                AND decided_at >= $2::date AND decided_at < $3::date) AS s`,
      [userId, monthStart(m), monthStart(nextMonth(m))],
    );
    return Decimal.max(D(r!.s), 0);
  }

  async generate(m: string, notes?: string | null) {
    if (m > localDate(new Date()).slice(0, 7)) throw new AppError('FUTURE_PERIOD', 'لا يمكن إعداد رواتب شهر لم يبدأ بعد');
    const exists = await q1<{ number: string }>(`SELECT number FROM payrolls WHERE period = $1::date`, [monthStart(m)]);
    if (exists) throw new AppError('PAYROLL_EXISTS', `مسيّر رواتب ${monthLabel(m)} موجود (${exists.number})`, 409);
    const employees = await q<any>(`SELECT * FROM employees WHERE is_active ORDER BY code`);
    if (employees.length === 0) throw new AppError('NO_EMPLOYEES', 'أضف الموظفين أولاً');
    const number = await nextNumber(SEQ.payroll);
    const p = await q1<{ id: string }>(
      `INSERT INTO payrolls(tenant_id, number, period, ssc_employee_rate, ssc_employer_rate, notes, created_by)
       VALUES (app_tenant_id(), $1, $2::date, $3, $4, $5, $6) RETURNING id`,
      [number, monthStart(m), SSC_EMPLOYEE_RATE, SSC_EMPLOYER_RATE, notes ?? null, ctx().userId],
    );
    for (const e of employees) {
      const salesBase = e.user_id && Number(e.commission_pct) > 0 ? await this.repSales(e.user_id, m) : D(0);
      const commission = r3(salesBase.mul(e.commission_pct).div(100));
      const base = { basic: D(e.basic_salary), allowances: D(e.allowances), commission, additions: D(0), deductions: D(0), incomeTax: D(e.income_tax),
        sscEnrolled: e.ssc_enrolled, empRate: D(SSC_EMPLOYEE_RATE), erRate: D(SSC_EMPLOYER_RATE) };
      // السلفة تُخصم تلقائياً بقدر ما يسمح الصافي
      const before = calcLine({ ...base, advance: D(0) });
      const advance = Decimal.max(Decimal.min(await this.advanceBalance(e.id), before.net), 0);
      await this.insertLine(p!.id, e.id, salesBase, { ...base, advance });
    }
    await audit('create', 'payroll', p!.id, { month: m });
    return this.get(p!.id);
  }

  private async insertLine(payrollId: string, employeeId: string, salesBase: Decimal, c: Calc) {
    const r = calcLine(c);
    if (r.net.isNeg()) throw new AppError('NET_NEGATIVE', 'الخصومات أكبر من الراتب؛ صافي الراتب لا يكون سالباً');
    await q(
      `INSERT INTO payroll_lines(tenant_id, payroll_id, employee_id, basic, allowances, sales_base, commission, additions, deductions,
                                 advance_deduction, ssc_base, ssc_employee, ssc_employer, income_tax, gross, net)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [payrollId, employeeId, s3(c.basic), s3(c.allowances), s3(salesBase), s3(c.commission), s3(c.additions), s3(c.deductions),
        s3(c.advance), s3(r.sscBase), s3(r.sscEmployee), s3(r.sscEmployer), s3(c.incomeTax), s3(r.gross), s3(r.net)],
    );
  }

  async updateLine(payrollId: string, lineId: string, b: z.infer<typeof lineSchema>) {
    const p = await this.lockPayroll(payrollId);
    if (p.status !== 'draft') throw new AppError('PAYROLL_POSTED', 'المسيّر مرحّل؛ لا يمكن تعديله');
    const l = await q1<any>(`SELECT * FROM payroll_lines WHERE id = $1 AND payroll_id = $2`, [lineId, payrollId]);
    if (!l) throw notFound('سطر الراتب');
    const c: Calc = {
      basic: D(l.basic), allowances: D(l.allowances),
      commission: D(b.commission ?? l.commission), additions: D(b.additions ?? l.additions), deductions: D(b.deductions ?? l.deductions),
      advance: D(b.advanceDeduction ?? l.advance_deduction), incomeTax: D(b.incomeTax ?? l.income_tax),
      // الراتب الخاضع ثابت من وقت إعداد المسيّر
      sscEnrolled: D(l.ssc_base).gt(0),
      empRate: D(p.ssc_employee_rate), erRate: D(p.ssc_employer_rate),
    };
    if (c.advance.gt(await this.advanceBalance(l.employee_id, payrollId))) throw new AppError('ADVANCE_TOO_HIGH', 'خصم السلفة أكبر من رصيد سلف الموظف');
    const r = calcLine(c);
    if (r.net.isNeg()) throw new AppError('NET_NEGATIVE', 'الخصومات أكبر من الراتب؛ صافي الراتب لا يكون سالباً');
    await q(
      `UPDATE payroll_lines SET commission = $2, additions = $3, deductions = $4, advance_deduction = $5, income_tax = $6,
              ssc_employee = $7, ssc_employer = $8, gross = $9, net = $10, notes = CASE WHEN $11 THEN $12 ELSE notes END
        WHERE id = $1`,
      [lineId, s3(c.commission), s3(c.additions), s3(c.deductions), s3(c.advance), s3(c.incomeTax),
        s3(r.sscEmployee), s3(r.sscEmployer), s3(r.gross), s3(r.net), b.notes !== undefined, b.notes ?? null],
    );
    return this.get(payrollId);
  }

  private async lockPayroll(id: string) {
    const p = await q1<any>(`SELECT * FROM payrolls WHERE id = $1 FOR UPDATE`, [id]);
    if (!p) throw notFound('مسيّر الرواتب');
    return p;
  }

  async remove(id: string) {
    const p = await this.lockPayroll(id);
    if (p.status !== 'draft') throw new AppError('PAYROLL_POSTED', 'لا يُحذف مسيّر مرحّل');
    await q(`DELETE FROM payrolls WHERE id = $1`, [id]);
    await audit('delete', 'payroll', id, { number: p.number });
    return { ok: true };
  }

  async post(id: string) {
    const p = await this.lockPayroll(id);
    if (p.status !== 'draft') throw new AppError('PAYROLL_POSTED', 'المسيّر مرحّل مسبقاً');
    const m = String(p.period).slice(0, 7);
    const lines = await q<any>(`SELECT * FROM payroll_lines WHERE payroll_id = $1`, [id]);
    if (lines.length === 0) throw new AppError('PAYROLL_EMPTY', 'المسيّر فارغ');
    // تحقق السلف عند الترحيل (قد تتغير بعد إعداد المسودة)
    for (const l of lines) {
      if (D(l.advance_deduction).gt(await this.advanceBalance(l.employee_id, id))) {
        throw new AppError('ADVANCE_TOO_HIGH', 'خصم سلفة في المسيّر أكبر من رصيد سلف الموظف؛ عدّل السطر');
      }
    }
    const t = (k: string) => sum(lines, (l) => D(l[k]));
    const fixed = t('basic').add(t('allowances')).add(t('additions'));
    // تاريخ القيد: آخر يوم في الشهر، أو اليوم إن كان الشهر لم ينتهِ
    const endDay = (await q1<{ d: string }>(`SELECT ($1::date + interval '1 month' - interval '1 day')::date::text AS d`, [monthStart(m)]))!.d;
    const today = localDate(new Date());
    const day = endDay < today ? endDay : today;
    const date = new Date((await q1<{ t: string }>(`SELECT ($1::date + time '12:00' AT TIME ZONE 'Asia/Amman')::text AS t`, [day]))!.t);
    await this.posting.post({
      date, description: `مسيّر رواتب ${monthLabel(m)} (${p.number})`, sourceType: 'payroll', sourceId: id,
      lines: [
        { account: 'SALARIES', debit: fixed },
        { account: 'SALARIES', credit: t('deductions'), memo: 'خصومات (غياب، جزاءات)' },
        { account: 'COMMISSIONS', debit: t('commission') },
        { account: 'SSC_EXPENSE', debit: t('ssc_employer') },
        { account: 'SSC_PAYABLE', credit: t('ssc_employee').add(t('ssc_employer')) },
        { account: 'INCOME_TAX_PAYABLE', credit: t('income_tax') },
        { account: 'EMPLOYEE_ADVANCES', credit: t('advance_deduction') },
        { account: 'SALARIES_PAYABLE', credit: t('net') },
      ],
    });
    await q(`UPDATE payrolls SET status = 'posted', posted_at = now(), posted_by = $2 WHERE id = $1`, [id, ctx().userId]);
    await audit('post', 'payroll', id, { number: p.number });
    return this.get(id);
  }

  async pay(id: string, b: z.infer<typeof paySchema>) {
    const p = await this.lockPayroll(id);
    if (p.status === 'draft') throw new AppError('PAYROLL_DRAFT', 'رحّل المسيّر أولاً');
    if (p.status === 'paid') throw new AppError('PAYROLL_PAID', 'الرواتب مدفوعة مسبقاً');
    const money = await moneyAccount(b.moneyAccountId);
    const net = (await q1<{ n: string }>(`SELECT coalesce(sum(net), 0) AS n FROM payroll_lines WHERE payroll_id = $1`, [id]))!.n;
    await this.posting.post({
      date: b.date, description: `دفع رواتب ${monthLabel(String(p.period).slice(0, 7))} (${p.number}) من ${money.name}`, sourceType: 'payroll_payment', sourceId: id,
      lines: [{ account: 'SALARIES_PAYABLE', debit: net }, { account: { id: money.account_id }, credit: net }],
    });
    await q(`UPDATE payrolls SET status = 'paid', paid_at = coalesce($3::timestamptz, now()), paid_by = $2, money_account_id = $4 WHERE id = $1`,
      [id, ctx().userId, b.date ?? null, money.id]);
    await audit('pay', 'payroll', id, { moneyAccountId: money.id, net });
    return this.get(id);
  }

  async get(id: string) {
    const p = await q1<any>(
      `SELECT p.*, to_char(p.period, 'YYYY-MM') AS month, ma.name AS money_account_name, pu.full_name AS posted_by_name, cu.full_name AS created_by_name
         FROM payrolls p LEFT JOIN money_accounts ma ON ma.id = p.money_account_id
         LEFT JOIN users pu ON pu.id = p.posted_by LEFT JOIN users cu ON cu.id = p.created_by
        WHERE p.id = $1`,
      [id],
    );
    if (!p) throw notFound('مسيّر الرواتب');
    const lines = await q<any>(
      `SELECT pl.*, e.code, e.full_name, e.job_title, e.commission_pct, e.iban, e.bank_name
         FROM payroll_lines pl JOIN employees e ON e.id = pl.employee_id WHERE pl.payroll_id = $1 ORDER BY e.code`,
      [id],
    );
    const keys = ['basic', 'allowances', 'commission', 'additions', 'deductions', 'advance_deduction', 'ssc_employee', 'ssc_employer', 'income_tax', 'gross', 'net'];
    const totals = Object.fromEntries(keys.map((k) => [k, s3(sum(lines, (l) => D(l[k])))]));
    return { payroll: { ...p, label: monthLabel(p.month) }, lines, totals };
  }

  async list() {
    const rows = await q<any>(
      `SELECT p.id, p.number, to_char(p.period, 'YYYY-MM') AS month, p.status, p.posted_at, p.paid_at,
              count(pl.id)::int AS employees, coalesce(sum(pl.gross), 0) AS gross, coalesce(sum(pl.net), 0) AS net,
              coalesce(sum(pl.ssc_employee + pl.ssc_employer), 0) AS ssc
         FROM payrolls p LEFT JOIN payroll_lines pl ON pl.payroll_id = p.id
        GROUP BY p.id ORDER BY p.period DESC`,
    );
    return rows.map((r) => ({ ...r, label: monthLabel(r.month) }));
  }
}

@Controller()
@Roles('accountant')
export class PayrollController {
  constructor(private svc: PayrollService, private posting: PostingService) {}

  // ---------------- الموظفون ----------------
  @Get('employees')
  employees(@Query('all') all?: string) {
    return q(
      `SELECT e.*, u.username, u.role AS user_role,
              (SELECT coalesce(sum(amount), 0) FROM employee_advances a WHERE a.employee_id = e.id)
            - (SELECT coalesce(sum(pl.advance_deduction), 0) FROM payroll_lines pl JOIN payrolls p ON p.id = pl.payroll_id
                WHERE pl.employee_id = e.id AND p.status <> 'draft') AS advance_balance
         FROM employees e LEFT JOIN users u ON u.id = e.user_id
        WHERE ($1 = 'true' OR e.is_active) ORDER BY e.is_active DESC, e.code`,
      [all ?? 'false'],
    );
  }

  /** مستخدمو النظام الذين لم يُربطوا بموظف بعد (لربط المندوب بعمولته) */
  @Get('employees/linkable-users')
  linkable() {
    return q(`SELECT u.id, u.full_name, u.username, u.role FROM users u WHERE u.is_active AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.user_id = u.id) ORDER BY u.role, u.full_name`);
  }

  @Get('employees/:id')
  async employee(@Param('id', ParseUUIDPipe) id: string) {
    const e = (await q<any>(`SELECT e.*, u.username FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = $1`, [id]))[0];
    if (!e) throw notFound('الموظف');
    const advances = await q(
      `SELECT a.*, ma.name AS money_account_name FROM employee_advances a JOIN money_accounts ma ON ma.id = a.money_account_id
        WHERE a.employee_id = $1 ORDER BY a.given_at DESC`, [id]);
    const payslips = await q(
      `SELECT pl.*, p.number, to_char(p.period, 'YYYY-MM') AS month, p.status FROM payroll_lines pl JOIN payrolls p ON p.id = pl.payroll_id
        WHERE pl.employee_id = $1 ORDER BY p.period DESC LIMIT 24`, [id]);
    return { employee: { ...e, advance_balance: s3(await this.svc.advanceBalance(id)) }, advances, payslips: payslips.map((x: any) => ({ ...x, label: monthLabel(x.month) })) };
  }

  @Post('employees')
  async createEmployee(@Body(new ZodPipe(employeeSchema)) b: z.infer<typeof employeeSchema>) {
    const r = await q1<any>(
      `INSERT INTO employees(tenant_id, code, full_name, user_id, job_title, phone, national_id, hire_date, basic_salary, allowances,
                             ssc_enrolled, ssc_number, commission_pct, income_tax, bank_name, iban)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *`,
      [b.code, b.fullName, b.userId ?? null, b.jobTitle ?? null, b.phone ?? null, b.nationalId ?? null, b.hireDate ?? null,
        s3(b.basicSalary), s3(b.allowances ?? 0), b.sscEnrolled ?? true, b.sscNumber ?? null, b.commissionPct ?? 0, s3(b.incomeTax ?? 0),
        b.bankName ?? null, b.iban ?? null],
    );
    await audit('create', 'employee', r.id, { ...b });
    return r;
  }

  @Patch('employees/:id')
  async updateEmployee(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(employeeSchema.partial())) b: Partial<z.infer<typeof employeeSchema>>) {
    const map: Record<string, [string, unknown]> = {
      code: ['code', b.code], fullName: ['full_name', b.fullName], userId: ['user_id', b.userId], jobTitle: ['job_title', b.jobTitle],
      phone: ['phone', b.phone], nationalId: ['national_id', b.nationalId], hireDate: ['hire_date', b.hireDate],
      basicSalary: ['basic_salary', b.basicSalary], allowances: ['allowances', b.allowances], sscEnrolled: ['ssc_enrolled', b.sscEnrolled],
      sscNumber: ['ssc_number', b.sscNumber], commissionPct: ['commission_pct', b.commissionPct], incomeTax: ['income_tax', b.incomeTax],
      bankName: ['bank_name', b.bankName], iban: ['iban', b.iban], isActive: ['is_active', b.isActive],
    };
    const sets: string[] = []; const vals: unknown[] = [id];
    for (const [k, [col, v]] of Object.entries(map)) {
      if ((b as any)[k] === undefined) continue;
      vals.push(v ?? null);
      sets.push(`${col} = $${vals.length}`);
    }
    if (sets.length === 0) return this.employee(id);
    const r = await q1(`UPDATE employees SET ${sets.join(', ')} WHERE id = $1 RETURNING id`, vals);
    if (!r) throw notFound('الموظف');
    await audit('update', 'employee', id, b);
    return this.employee(id);
  }

  // ---------------- السلف ----------------
  @Get('employee-advances')
  advances() {
    return q(
      `SELECT a.*, e.full_name, e.code, ma.name AS money_account_name FROM employee_advances a
         JOIN employees e ON e.id = a.employee_id JOIN money_accounts ma ON ma.id = a.money_account_id ORDER BY a.given_at DESC LIMIT 300`,
    );
  }

  @Post('employee-advances')
  async giveAdvance(@Body(new ZodPipe(advanceSchema)) b: z.infer<typeof advanceSchema>) {
    const e = await q1<any>(`SELECT id, full_name, is_active FROM employees WHERE id = $1`, [b.employeeId]);
    if (!e || !e.is_active) throw notFound('الموظف');
    const money = await moneyAccount(b.moneyAccountId);
    const number = await nextNumber(SEQ.advance);
    const r = await q1<any>(
      `INSERT INTO employee_advances(tenant_id, number, employee_id, amount, money_account_id, given_at, notes, created_by)
       VALUES (app_tenant_id(), $1, $2, $3, $4, coalesce($5::timestamptz, now()), $6, $7) RETURNING *`,
      [number, e.id, s3(b.amount), money.id, b.date ?? null, b.notes ?? null, ctx().userId],
    );
    await this.posting.post({
      date: b.date, description: `سلفة ${number} للموظف ${e.full_name} من ${money.name}`, sourceType: 'employee_advance', sourceId: r.id,
      lines: [{ account: 'EMPLOYEE_ADVANCES', debit: b.amount }, { account: { id: money.account_id }, credit: b.amount }],
    });
    await audit('create', 'employee_advance', r.id, b);
    return r;
  }

  // ---------------- مسيّر الرواتب ----------------
  @Get('payrolls')
  payrolls() { return this.svc.list(); }

  @Post('payrolls')
  create(@Body(new ZodPipe(z.object({ month: zMonth, notes: opt(z.string().max(300)) }))) b: { month: string; notes?: string | null }) {
    return this.svc.generate(b.month, b.notes);
  }

  @Get('payrolls/:id')
  payroll(@Param('id', ParseUUIDPipe) id: string) { return this.svc.get(id); }

  @Patch('payrolls/:id/lines/:lineId')
  updateLine(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string, @Body(new ZodPipe(lineSchema)) b: z.infer<typeof lineSchema>) {
    return this.svc.updateLine(id, lineId, b);
  }

  @Delete('payrolls/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) { return this.svc.remove(id); }

  @Post('payrolls/:id/post')
  post(@Param('id', ParseUUIDPipe) id: string) { return this.svc.post(id); }

  @Post('payrolls/:id/pay')
  pay(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(paySchema)) b: z.infer<typeof paySchema>) { return this.svc.pay(id, b); }
}
