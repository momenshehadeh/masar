import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { ctx, q, q1 } from '../../common/db';
import { AppError, notFound } from '../../common/errors';
import { D, s3 } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { zDate, zNonNeg, zPos, zUuid } from '../../common/zod';
import { PostingService } from '../accounting/posting.service';

export const moneyAccountSchema = z.object({
  kind: z.enum(['cash', 'bank']),
  name: z.string().trim().min(1),
  bankName: z.string().nullable().optional(),
  accountNo: z.string().nullable().optional(),
  iban: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const transferSchema = z.object({
  fromAccountId: zUuid,
  toAccountId: zUuid,
  amount: zPos,
  reference: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  date: z.string().datetime().optional(),
});

export const chequeActionSchema = z.object({
  action: z.enum(['clear', 'bounce']),
  moneyAccountId: zUuid.optional(),
  date: z.string().datetime().optional(),
  note: z.string().max(500).nullable().optional(),
});

export const expenseSchema = z.object({
  accountId: zUuid,
  amount: zPos,
  taxAmount: zNonNeg.optional(),
  moneyAccountId: zUuid.optional(),
  repId: zUuid.optional(),
  warehouseId: zUuid.nullable().optional(),
  payee: z.string().nullable().optional(),
  reference: z.string().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  attachmentUrl: z.string().max(1000).nullable().optional(),
  odometer: z.number().int().min(0).max(5_000_000).nullable().optional(),
  date: z.string().datetime().optional(),
}).refine((v) => !!v.moneyAccountId !== !!v.repId, { message: 'اختر جهة الدفع: صندوق/بنك أو كاش مندوب', path: ['moneyAccountId'] });

export const voidSchema = z.object({ reason: z.string().trim().min(3, 'سبب الإلغاء مطلوب') });

interface MoneyAccount { id: string; kind: 'cash' | 'bank'; name: string; account_id: string; is_active: boolean }

/** حساب صندوق/بنك فعّال مع حسابه في الدليل */
export async function moneyAccount(id: string, kinds: Array<'cash' | 'bank'> = ['cash', 'bank']): Promise<MoneyAccount> {
  const m = await q1<MoneyAccount>(`SELECT id, kind, name, account_id, is_active FROM money_accounts WHERE id = $1`, [id]);
  if (!m) throw notFound('الصندوق أو الحساب البنكي');
  if (!m.is_active) throw new AppError('ACCOUNT_INACTIVE', `${m.name} موقوف`);
  if (!kinds.includes(m.kind)) throw new AppError('ACCOUNT_KIND', kinds[0] === 'bank' ? 'اختر حساباً بنكياً' : 'اختر صندوقاً');
  return m;
}

/** يسجّل الشيك في الدفتر عند إنشاء سند القبض أو الصرف (داخل نفس المعاملة) */
export async function registerCheque(c: {
  direction: 'in' | 'out'; sourceType: 'payment' | 'supplier_payment'; sourceId: string; sourceNumber: string;
  chequeNo: string; bankName?: string | null; dueDate: string; amount: string; customerId?: string; supplierId?: string; at?: Date | string | null;
}) {
  await q(
    `INSERT INTO cheques(tenant_id, direction, source_type, source_id, source_number, cheque_no, bank_name, due_date, amount, customer_id, supplier_id, created_at)
     VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, coalesce($11::timestamptz, now()))`,
    [c.direction, c.sourceType, c.sourceId, c.sourceNumber, c.chequeNo, c.bankName ?? null, c.dueDate, c.amount, c.customerId ?? null, c.supplierId ?? null, c.at ?? null],
  );
}

const BALANCE_SQL = `(SELECT coalesce(sum(jl.debit - jl.credit), 0) FROM journal_lines jl WHERE jl.account_id = m.account_id)`;

@Injectable()
export class FinanceService {
  constructor(private posting: PostingService) {}

  // ---------------------------- الصناديق والبنوك ----------------------------

  moneyAccounts(all = false) {
    return q(
      `SELECT m.id, m.kind, m.name, m.bank_name, m.account_no, m.iban, m.is_active, a.code AS gl_code, ${BALANCE_SQL} AS balance
         FROM money_accounts m JOIN accounts a ON a.id = m.account_id
        WHERE $1 OR m.is_active ORDER BY m.kind DESC, a.code`,
      [all],
    );
  }

  async createMoneyAccount(b: z.infer<typeof moneyAccountSchema>) {
    const parent = b.kind === 'cash' ? '1101' : '1104';
    const last = await q1<{ code: string }>(`SELECT code FROM accounts WHERE code ~ $1 ORDER BY code DESC LIMIT 1`, [`^${parent}[0-9]{2}$`]);
    const code = `${parent}${String((last ? Number(last.code.slice(4)) : 0) + 1).padStart(2, '0')}`;
    const gl = await q1<{ id: string }>(`INSERT INTO accounts(tenant_id, code, name, type) VALUES (app_tenant_id(), $1, $2, 'asset') RETURNING id`, [code, b.name]);
    const m = await q1<{ id: string }>(
      `INSERT INTO money_accounts(tenant_id, kind, name, bank_name, account_no, iban, account_id) VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6) RETURNING id`,
      [b.kind, b.name, b.bankName ?? null, b.accountNo ?? null, b.iban ?? null, gl!.id],
    );
    await audit('create', 'money_account', m!.id, b);
    return this.moneyAccountGet(m!.id);
  }

  async updateMoneyAccount(id: string, b: Partial<z.infer<typeof moneyAccountSchema>>) {
    const r = await q1<{ account_id: string }>(
      `UPDATE money_accounts SET name = coalesce($2, name), bank_name = coalesce($3, bank_name), account_no = coalesce($4, account_no),
              iban = coalesce($5, iban), is_active = coalesce($6, is_active) WHERE id = $1 RETURNING account_id`,
      [id, b.name ?? null, b.bankName ?? null, b.accountNo ?? null, b.iban ?? null, b.isActive ?? null],
    );
    if (!r) throw notFound('الحساب');
    if (b.name) await q(`UPDATE accounts SET name = $2 WHERE id = $1 AND system_key IS NULL`, [r.account_id, b.name]);
    await audit('update', 'money_account', id, b);
    return this.moneyAccountGet(id);
  }

  async moneyAccountGet(id: string) {
    const m = await q1(
      `SELECT m.*, a.code AS gl_code, ${BALANCE_SQL} AS balance FROM money_accounts m JOIN accounts a ON a.id = m.account_id WHERE m.id = $1`, [id]);
    if (!m) throw notFound('الحساب');
    return m;
  }

  /** حركة الصندوق/البنك من دفتر الأستاذ */
  async moneyStatement(id: string, from?: string, to?: string) {
    const m = await this.moneyAccountGet(id);
    const rows = await q<any>(
      `SELECT je.entry_date, je.number AS entry_number, je.description, je.source_type, je.source_id, jl.debit, jl.credit,
              sum(jl.debit - jl.credit) OVER (ORDER BY je.entry_date, je.number, jl.id) AS running_balance
         FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
        WHERE jl.account_id = $1 ORDER BY je.entry_date, je.number, jl.id`,
      [m.account_id],
    );
    const end = to ? new Date(new Date(to).getTime() + 86400000) : null;
    const inRange = rows.filter((r) => (!from || r.entry_date >= new Date(from)) && (!end || r.entry_date < end));
    const before = rows.filter((r) => from && r.entry_date < new Date(from));
    return { account: m, opening: before.length ? before[before.length - 1].running_balance : '0.000', lines: inRange.reverse() };
  }

  async transfer(b: z.infer<typeof transferSchema>) {
    if (b.fromAccountId === b.toAccountId) throw new AppError('SAME_ACCOUNT', 'اختر حسابين مختلفين');
    const from = await moneyAccount(b.fromAccountId);
    const to = await moneyAccount(b.toAccountId);
    const number = await nextNumber(SEQ.moneyTransfer);
    const t = await q1<{ id: string }>(
      `INSERT INTO money_transfers(tenant_id, number, from_account_id, to_account_id, amount, reference, notes, transfer_date, created_by)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()), $8) RETURNING id`,
      [number, from.id, to.id, s3(b.amount), b.reference ?? null, b.notes ?? null, b.date ?? null, ctx().userId],
    );
    await this.posting.post({
      date: b.date, description: `تحويل ${number} من ${from.name} إلى ${to.name}`, sourceType: 'money_transfer', sourceId: t!.id,
      lines: [{ account: { id: to.account_id }, debit: b.amount }, { account: { id: from.account_id }, credit: b.amount }],
    });
    await audit('create', 'money_transfer', t!.id, { number, amount: b.amount });
    return q1(`SELECT * FROM money_transfers WHERE id = $1`, [t!.id]);
  }

  transfers() {
    return q(
      `SELECT t.*, f.name AS from_name, x.name AS to_name, u.full_name AS created_by_name
         FROM money_transfers t JOIN money_accounts f ON f.id = t.from_account_id JOIN money_accounts x ON x.id = t.to_account_id
         LEFT JOIN users u ON u.id = t.created_by ORDER BY t.transfer_date DESC LIMIT 200`,
    );
  }

  // ---------------------------- دفتر الشيكات ----------------------------

  cheques(f: { direction?: string; status?: string; from?: string; to?: string }) {
    return q(
      `SELECT ch.*, coalesce(c.name, s.name) AS party_name, m.name AS money_account_name, u.full_name AS decided_by_name,
              (ch.due_date - (now() AT TIME ZONE 'Asia/Amman')::date) AS days_to_due
         FROM cheques ch LEFT JOIN customers c ON c.id = ch.customer_id LEFT JOIN suppliers s ON s.id = ch.supplier_id
         LEFT JOIN money_accounts m ON m.id = ch.money_account_id LEFT JOIN users u ON u.id = ch.decided_by
        WHERE ($1::text IS NULL OR ch.direction = $1) AND ($2::text IS NULL OR ch.status = $2)
          AND ($3::date IS NULL OR ch.due_date >= $3::date) AND ($4::date IS NULL OR ch.due_date <= $4::date)
        ORDER BY CASE ch.status WHEN 'pending' THEN 0 ELSE 1 END, ch.due_date, ch.created_at LIMIT 500`,
      [f.direction ?? null, f.status ?? null, f.from ?? null, f.to ?? null],
    );
  }

  /** ملخص الشيكات المعلّقة: الواردة والصادرة، والمستحق منها حتى اليوم */
  async chequeSummary() {
    return q1(
      `SELECT coalesce(sum(amount) FILTER (WHERE direction = 'in'), 0) AS in_pending,
              count(*) FILTER (WHERE direction = 'in') AS in_count,
              coalesce(sum(amount) FILTER (WHERE direction = 'in' AND due_date <= (now() AT TIME ZONE 'Asia/Amman')::date), 0) AS in_due,
              coalesce(sum(amount) FILTER (WHERE direction = 'out'), 0) AS out_pending,
              count(*) FILTER (WHERE direction = 'out') AS out_count,
              coalesce(sum(amount) FILTER (WHERE direction = 'out' AND due_date <= (now() AT TIME ZONE 'Asia/Amman')::date), 0) AS out_due
         FROM cheques WHERE status = 'pending'`,
    );
  }

  /**
   * تحصيل/صرف الشيك أو ارتداده:
   *  وارد محصّل:  من ح/ البنك      إلى ح/ شيكات برسم التحصيل
   *  وارد مرتد:   من ح/ ذمة العميل  إلى ح/ شيكات برسم التحصيل  (يرجع الدين على العميل)
   *  صادر مصروف:  من ح/ شيكات آجلة الدفع  إلى ح/ البنك
   *  صادر مرتد:   من ح/ شيكات آجلة الدفع  إلى ح/ ذمة المورد  (يرجع الدين للمورد)
   */
  async chequeAction(id: string, b: z.infer<typeof chequeActionSchema>) {
    const ch = await q1<any>(`SELECT * FROM cheques WHERE id = $1 FOR UPDATE`, [id]);
    if (!ch) throw notFound('الشيك');
    if (ch.status !== 'pending') throw new AppError('CHEQUE_DECIDED', `الشيك ${ch.cheque_no} ${ch.status === 'cleared' ? 'محصّل' : 'مرتد'} مسبقاً`);
    if (b.action === 'bounce' && !b.note?.trim()) throw new AppError('NOTE_REQUIRED', 'اكتب سبب الارتداد');
    const party = ch.direction === 'in'
      ? (await q1<{ name: string }>(`SELECT name FROM customers WHERE id = $1`, [ch.customer_id]))!.name
      : (await q1<{ name: string }>(`SELECT name FROM suppliers WHERE id = $1`, [ch.supplier_id]))!.name;
    let bank: MoneyAccount | null = null;
    if (b.action === 'clear') {
      if (!b.moneyAccountId) throw new AppError('BANK_REQUIRED', 'اختر الحساب البنكي');
      bank = await moneyAccount(b.moneyAccountId, ['bank']);
    }
    const amount = ch.amount;
    const label = ch.direction === 'in'
      ? (b.action === 'clear' ? `تحصيل شيك ${ch.cheque_no} من ${party} في ${bank!.name}` : `ارتداد شيك ${ch.cheque_no} من ${party}`)
      : (b.action === 'clear' ? `صرف شيك ${ch.cheque_no} للمورد ${party} من ${bank!.name}` : `ارتداد شيك ${ch.cheque_no} للمورد ${party}`);
    const lines = ch.direction === 'in'
      ? [
        b.action === 'clear'
          ? { account: { id: bank!.account_id }, debit: amount }
          : { account: 'AR' as const, debit: amount, customerId: ch.customer_id, memo: b.note ?? undefined },
        { account: 'CHEQUES' as const, credit: amount },
      ]
      : [
        { account: 'CHEQUES_PAYABLE' as const, debit: amount },
        b.action === 'clear'
          ? { account: { id: bank!.account_id }, credit: amount }
          : { account: 'AP' as const, credit: amount, supplierId: ch.supplier_id, memo: b.note ?? undefined },
      ];
    await this.posting.post({ date: b.date, description: label, sourceType: b.action === 'clear' ? 'cheque_clear' : 'cheque_bounce', sourceId: ch.id, lines });
    await q(
      `UPDATE cheques SET status = $2, status_at = coalesce($3::timestamptz, now()), status_note = $4, money_account_id = $5, decided_by = $6 WHERE id = $1`,
      [id, b.action === 'clear' ? 'cleared' : 'bounced', b.date ?? null, b.note?.trim() || null, bank?.id ?? null, ctx().userId],
    );
    await audit(b.action, 'cheque', id, { chequeNo: ch.cheque_no, amount });
    return (await this.cheques({})).find((x: any) => x.id === id);
  }

  // ---------------------------- المصاريف ----------------------------

  /** تصنيفات المصاريف = حسابات المصاريف في الدليل عدا الحسابات التي تُحرَّك تلقائياً */
  categories() {
    return q(
      `SELECT a.id, a.code, a.name FROM accounts a
        WHERE a.type = 'expense' AND a.is_active AND (a.system_key IS NULL OR a.system_key = 'OPEX') ORDER BY a.code`,
    );
  }

  async createExpense(b: z.infer<typeof expenseSchema>) {
    const cat = await q1<{ id: string; name: string; type: string; system_key: string | null }>(`SELECT id, name, type, system_key FROM accounts WHERE id = $1`, [b.accountId]);
    if (!cat || cat.type !== 'expense' || (cat.system_key && cat.system_key !== 'OPEX')) throw new AppError('CATEGORY_INVALID', 'اختر تصنيف مصروف صالح');
    let source: { account: { id: string } | 'CASH_REPS'; repId?: string; label: string };
    if (b.moneyAccountId) {
      const m = await moneyAccount(b.moneyAccountId);
      source = { account: { id: m.account_id }, label: m.name };
    } else {
      const rep = await q1<{ id: string; full_name: string; role: string }>(`SELECT id, full_name, role FROM users WHERE id = $1`, [b.repId]);
      if (!rep || rep.role !== 'rep') throw notFound('المندوب');
      source = { account: 'CASH_REPS', repId: rep.id, label: `كاش المندوب ${rep.full_name}` };
    }
    const tax = D(b.taxAmount ?? 0);
    const total = D(b.amount).add(tax);
    const number = await nextNumber(SEQ.expense);
    const e = await q1<{ id: string }>(
      `INSERT INTO expenses(tenant_id, number, expense_date, account_id, amount, tax_amount, money_account_id, rep_id, warehouse_id, payee, reference, notes, attachment_url, created_by, odometer)
       VALUES (app_tenant_id(), $1, coalesce($2::timestamptz, now()), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
      [number, b.date ?? null, cat.id, s3(b.amount), s3(tax), b.moneyAccountId ?? null, b.repId ?? null, b.warehouseId ?? null,
        b.payee ?? null, b.reference ?? null, b.notes ?? null, b.attachmentUrl ?? null, ctx().userId, b.warehouseId ? (b.odometer ?? null) : null],
    );
    await this.posting.post({
      date: b.date, description: `مصروف ${number}: ${cat.name}${b.payee ? ` — ${b.payee}` : ''} (من ${source.label})`, sourceType: 'expense', sourceId: e!.id,
      lines: [
        { account: { id: cat.id }, debit: b.amount, repId: b.repId ?? null, warehouseId: b.warehouseId ?? null, memo: b.notes ?? undefined },
        { account: 'GST_INPUT', debit: tax },
        { account: source.account, credit: total, repId: source.repId ?? null },
      ],
    });
    await audit('create', 'expense', e!.id, { number, amount: s3(total) });
    return this.expense(e!.id);
  }

  /** إلغاء مصروف بقيد عكسي (المصروف نفسه يبقى في السجل) */
  async voidExpense(id: string, reason: string) {
    const e = await q1<any>(`SELECT * FROM expenses WHERE id = $1 FOR UPDATE`, [id]);
    if (!e) throw notFound('المصروف');
    if (e.status === 'void') throw new AppError('ALREADY_VOID', 'المصروف ملغى مسبقاً');
    const orig = await q<any>(
      `SELECT jl.account_id, jl.debit, jl.credit, jl.rep_id, jl.warehouse_id FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
        WHERE je.source_type = 'expense' AND je.source_id = $1`,
      [id],
    );
    await this.posting.post({
      description: `إلغاء المصروف ${e.number}: ${reason}`, sourceType: 'expense_void', sourceId: id,
      lines: orig.map((l) => ({ account: { id: l.account_id }, debit: l.credit, credit: l.debit, repId: l.rep_id, warehouseId: l.warehouse_id })),
    });
    await q(`UPDATE expenses SET status = 'void', void_reason = $2, voided_at = now(), voided_by = $3 WHERE id = $1`, [id, reason, ctx().userId]);
    await audit('void', 'expense', id, { reason });
    return this.expense(id);
  }

  expenses(f: { from?: string; to?: string; accountId?: string; repId?: string }) {
    return q(
      `SELECT e.id, e.number, e.expense_date, e.amount, e.tax_amount, e.amount + e.tax_amount AS total, e.payee, e.reference, e.notes,
              e.attachment_url, e.status, a.name AS category, a.id AS account_id, coalesce(m.name, 'كاش ' || r.full_name) AS paid_from,
              w.name AS warehouse_name, u.full_name AS created_by_name
         FROM expenses e JOIN accounts a ON a.id = e.account_id LEFT JOIN money_accounts m ON m.id = e.money_account_id
         LEFT JOIN users r ON r.id = e.rep_id LEFT JOIN warehouses w ON w.id = e.warehouse_id LEFT JOIN users u ON u.id = e.created_by
        WHERE ($1::date IS NULL OR e.expense_date >= $1::date) AND ($2::date IS NULL OR e.expense_date < $2::date + 1)
          AND ($3::uuid IS NULL OR e.account_id = $3) AND ($4::uuid IS NULL OR e.rep_id = $4)
        ORDER BY e.expense_date DESC, e.number DESC LIMIT 500`,
      [f.from ?? null, f.to ?? null, f.accountId ?? null, f.repId ?? null],
    );
  }

  async expense(id: string) {
    const e = await q1(
      `SELECT e.*, e.amount + e.tax_amount AS total, a.name AS category, coalesce(m.name, 'كاش ' || r.full_name) AS paid_from,
              w.name AS warehouse_name, u.full_name AS created_by_name, v.full_name AS voided_by_name
         FROM expenses e JOIN accounts a ON a.id = e.account_id LEFT JOIN money_accounts m ON m.id = e.money_account_id
         LEFT JOIN users r ON r.id = e.rep_id LEFT JOIN warehouses w ON w.id = e.warehouse_id
         LEFT JOIN users u ON u.id = e.created_by LEFT JOIN users v ON v.id = e.voided_by WHERE e.id = $1`,
      [id],
    );
    if (!e) throw notFound('المصروف');
    return e;
  }

  /** مجموع المصاريف حسب التصنيف للفترة (بعد الإلغاءات) */
  expenseSummary(from?: string, to?: string) {
    return q(
      `SELECT a.id, a.code, a.name, coalesce(sum(e.amount), 0) AS amount, count(e.id) AS count
         FROM expenses e JOIN accounts a ON a.id = e.account_id
        WHERE e.status = 'posted' AND ($1::date IS NULL OR e.expense_date >= $1::date) AND ($2::date IS NULL OR e.expense_date < $2::date + 1)
        GROUP BY a.id ORDER BY amount DESC`,
      [from ?? null, to ?? null],
    );
  }
}
