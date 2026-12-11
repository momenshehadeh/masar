import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { ctx, q, q1 } from '../../common/db';
import { AppError, notFound } from '../../common/errors';
import { D, Decimal, s3 } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { zDate, zNonNeg, zPos, zUuid } from '../../common/zod';
import { PostingService } from '../accounting/posting.service';
import { moneyAccount, registerCheque } from '../finance/finance.service';
import { lockSupplier } from '../stock/stock-docs.service';

export const supplierSchema = z.object({
  code: z.string().trim().min(1),
  name: z.string().trim().min(1),
  contactName: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  taxNumber: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  paymentTermsDays: z.number().int().min(0).max(365).optional(),
  notes: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

/** رصيد افتتاحي عند إنشاء المورد (ما علينا له قبل بدء العمل على النظام) */
export const createSupplierSchema = supplierSchema.extend({ openingBalance: zNonNeg.optional() });

export const supplierPaymentSchema = z.object({
  supplierId: zUuid,
  method: z.enum(['cash', 'cheque', 'transfer']),
  amount: zPos,
  chequeNo: z.string().nullable().optional(),
  chequeDueDate: zDate.nullable().optional(),
  bankName: z.string().nullable().optional(),
  reference: z.string().nullable().optional(),
  /** الصندوق أو البنك الذي خرج منه المبلغ (للنقد والحوالة) */
  moneyAccountId: zUuid.nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  paidAt: z.string().datetime().optional(),
});

const FIELDS: Array<[keyof z.infer<typeof supplierSchema>, string]> = [
  ['code', 'code'], ['name', 'name'], ['contactName', 'contact_name'], ['phone', 'phone'], ['taxNumber', 'tax_number'],
  ['address', 'address'], ['paymentTermsDays', 'payment_terms_days'], ['notes', 'notes'], ['isActive', 'is_active'],
];

/** ما علينا للمورد = دائن − مدين على حساب ذمم الموردين */
export const SUPPLIER_BALANCE_SQL = `(SELECT coalesce(sum(jl.credit - jl.debit), 0) FROM journal_lines jl
   JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'AP' WHERE jl.supplier_id = s.id)`;

const METHOD_ACCOUNT = { cash: 'CASH_MAIN', transfer: 'BANK', cheque: 'CHEQUES_PAYABLE' } as const;
const METHOD_LABEL = { cash: 'نقداً', transfer: 'تحويل بنكي', cheque: 'شيك' } as const;

interface OpenDoc { id: string | null; number: string; date: string; due_date: string | null; total: Decimal; paid: Decimal; outstanding: Decimal }

@Injectable()
export class PurchasesService {
  constructor(private posting: PostingService) {}

  // ---------------------------- الموردون ----------------------------

  list(f: { search?: string; active?: boolean }) {
    return q(
      `SELECT s.id, s.code, s.name, s.contact_name, s.phone, s.tax_number, s.payment_terms_days, s.is_active,
              ${SUPPLIER_BALANCE_SQL} AS balance,
              (SELECT max(d.doc_date) FROM stock_documents d WHERE d.supplier_id = s.id AND d.type = 'receipt') AS last_purchase_at
         FROM suppliers s
        WHERE ($1::text IS NULL OR s.name ILIKE '%' || $1 || '%' OR s.code ILIKE $1 || '%' OR s.phone LIKE '%' || $1 || '%')
          AND ($2::boolean IS NULL OR s.is_active = $2)
        ORDER BY s.name`,
      [f.search || null, f.active ?? null],
    );
  }

  async get(id: string) {
    const s = await q1(`SELECT s.*, ${SUPPLIER_BALANCE_SQL} AS balance FROM suppliers s WHERE s.id = $1`, [id]);
    if (!s) throw notFound('المورد');
    return s;
  }

  async create(b: z.infer<typeof createSupplierSchema>) {
    const { openingBalance, ...data } = b;
    const cols = FIELDS.filter(([k]) => data[k] !== undefined);
    const dup = await q1(`SELECT 1 FROM suppliers WHERE code = $1`, [data.code]);
    if (dup) throw new AppError('DUPLICATE', `رمز المورد ${data.code} مستخدم`, 409);
    const r = await q1<{ id: string }>(
      `INSERT INTO suppliers(tenant_id, ${cols.map(([, c]) => c).join(', ')}) VALUES (app_tenant_id(), ${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      cols.map(([k]) => data[k]),
    );
    if (openingBalance && D(openingBalance).gt(0)) {
      await this.posting.post({
        description: `رصيد افتتاحي للمورد ${data.name}`, sourceType: 'supplier_opening', sourceId: r!.id,
        lines: [
          { account: 'RETAINED', debit: openingBalance },
          { account: 'AP', credit: openingBalance, supplierId: r!.id, memo: data.name },
        ],
      });
    }
    await audit('create', 'supplier', r!.id, b);
    return this.get(r!.id);
  }

  async update(id: string, b: Partial<z.infer<typeof supplierSchema>>) {
    const cols = FIELDS.filter(([k]) => b[k] !== undefined);
    if (cols.length) {
      if (b.code) {
        const dup = await q1(`SELECT 1 FROM suppliers WHERE code = $1 AND id <> $2`, [b.code, id]);
        if (dup) throw new AppError('DUPLICATE', `رمز المورد ${b.code} مستخدم`, 409);
      }
      const r = await q(`UPDATE suppliers SET ${cols.map(([, c], i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING id`, [id, ...cols.map(([k]) => b[k])]);
      if (!r.length) throw notFound('المورد');
      await audit('update', 'supplier', id, b);
    }
    return this.get(id);
  }

  /** كشف حساب المورد من دفتر الأستاذ: الرصيد الجاري = ما علينا له */
  async statement(id: string, from?: string, to?: string) {
    const supplier = await this.get(id);
    const rows = await q<any>(
      `SELECT je.entry_date, je.number AS entry_number, je.description, je.source_type, je.source_id, jl.debit, jl.credit,
              sum(jl.credit - jl.debit) OVER (ORDER BY je.entry_date, je.number) AS running_balance
         FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
         JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'AP'
        WHERE jl.supplier_id = $1
        ORDER BY je.entry_date, je.number`,
      [id],
    );
    const end = to ? new Date(new Date(to).getTime() + 86400000) : null;
    const inRange = rows.filter((r) => (!from || r.entry_date >= new Date(from)) && (!end || r.entry_date < end));
    const before = rows.filter((r) => from && r.entry_date < new Date(from));
    const opening = before.length ? before[before.length - 1].running_balance : '0.000';
    return { supplier: { id: supplier.id, code: supplier.code, name: supplier.name, balance: supplier.balance }, opening, lines: inRange };
  }

  /**
   * الفواتير المفتوحة لمورد: الدفعات والمرتجعات تُطبّق على الأقدم استحقاقاً أولاً (FIFO).
   * الرصيد الافتتاحي يعامل كأقدم «فاتورة».
   */
  async openDocs(supplierId: string): Promise<OpenDoc[]> {
    const credits = await q<{ id: string | null; number: string; date: string; due_date: string | null; total: string }>(
      `SELECT d.id, d.number, d.doc_date AS date, d.due_date, d.total_cost + d.input_tax AS total
         FROM stock_documents d WHERE d.supplier_id = $1 AND d.type = 'receipt'
       UNION ALL
       SELECT NULL, 'رصيد افتتاحي', je.entry_date, je.entry_date::date, jl.credit
         FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
        WHERE jl.supplier_id = $1 AND je.source_type = 'supplier_opening' AND jl.credit > 0
       ORDER BY 4 NULLS LAST, 3`,
      [supplierId],
    );
    const paidRow = await q1<{ d: string }>(
      `SELECT coalesce(sum(jl.debit), 0) AS d FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'AP'
        WHERE jl.supplier_id = $1`,
      [supplierId],
    );
    let pool = D(paidRow!.d);
    return credits.map((c) => {
      const total = D(c.total);
      const paid = Decimal.min(pool, total);
      pool = pool.sub(paid);
      return { id: c.id, number: c.number, date: c.date, due_date: c.due_date, total, paid, outstanding: total.sub(paid) };
    });
  }

  /** أعمار ذمم الموردين حسب تاريخ الاستحقاق */
  async aging() {
    const suppliers = await q<{ id: string; code: string; name: string }>(
      `SELECT s.id, s.code, s.name FROM suppliers s WHERE ${SUPPLIER_BALANCE_SQL} <> 0 ORDER BY s.name`,
    );
    const today = await q1<{ d: string }>(`SELECT (now() AT TIME ZONE 'Asia/Amman')::date::text AS d`);
    const t0 = new Date(today!.d).getTime();
    const out = [];
    for (const s of suppliers) {
      const b = { current: D(0), d30: D(0), d60: D(0), d90: D(0), over90: D(0) };
      for (const d of await this.openDocs(s.id)) {
        if (d.outstanding.lte(0)) continue;
        const due = d.due_date ? new Date(String(d.due_date).slice(0, 10)).getTime() : new Date(d.date).getTime();
        const late = Math.floor((t0 - due) / 86400000);
        const k = late <= 0 ? 'current' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : late <= 90 ? 'd90' : 'over90';
        b[k] = b[k].add(d.outstanding);
      }
      const total = b.current.add(b.d30).add(b.d60).add(b.d90).add(b.over90);
      out.push({ ...s, current: s3(b.current), d30: s3(b.d30), d60: s3(b.d60), d90: s3(b.d90), over90: s3(b.over90), total: s3(total) });
    }
    return out;
  }

  // ---------------------------- فواتير الشراء ----------------------------

  async purchases(f: { supplierId?: string; from?: string; to?: string; type?: 'receipt' | 'purchase_return' }) {
    const rows = await q<any>(
      `SELECT d.id, d.number, d.type, d.doc_date, d.due_date, d.reference, d.supplier_id, coalesce(s.name, d.supplier_name) AS supplier_name,
              d.total_cost, d.input_tax, d.total_cost + d.input_tax AS total, w.name AS warehouse_name
         FROM stock_documents d
         LEFT JOIN suppliers s ON s.id = d.supplier_id
         LEFT JOIN warehouses w ON w.id = coalesce(d.to_warehouse_id, d.from_warehouse_id)
        WHERE d.type = ANY($1::text[])
          AND ($2::uuid IS NULL OR d.supplier_id = $2)
          AND ($3::date IS NULL OR d.doc_date >= $3::date)
          AND ($4::date IS NULL OR d.doc_date < $4::date + 1)
        ORDER BY d.doc_date DESC, d.number DESC LIMIT 300`,
      [f.type ? [f.type] : ['receipt', 'purchase_return'], f.supplierId ?? null, f.from ?? null, f.to ?? null],
    );
    // حالة السداد لفواتير الموردين المسجّلين
    const status = new Map<string, OpenDoc>();
    for (const sid of new Set(rows.filter((r) => r.supplier_id && r.type === 'receipt').map((r) => r.supplier_id as string))) {
      for (const d of await this.openDocs(sid)) if (d.id) status.set(d.id, d);
    }
    return rows.map((r) => {
      const st = status.get(r.id);
      return { ...r, paid: st ? s3(st.paid) : null, outstanding: st ? s3(st.outstanding) : null };
    });
  }

  // ---------------------------- سندات الصرف ----------------------------

  async pay(input: z.infer<typeof supplierPaymentSchema>) {
    const supplier = await lockSupplier(input.supplierId);
    if (input.method === 'cheque' && (!input.chequeNo || !input.chequeDueDate)) throw new AppError('CHEQUE_DETAILS', 'رقم الشيك وتاريخ الاستحقاق مطلوبان');
    const money = input.method !== 'cheque' && input.moneyAccountId
      ? await moneyAccount(input.moneyAccountId, input.method === 'transfer' ? ['bank'] : ['cash', 'bank']) : null;
    const number = await nextNumber(SEQ.supplierPayment);
    const p = await q1<{ id: string }>(
      `INSERT INTO supplier_payments(tenant_id, number, supplier_id, method, amount, cheque_no, cheque_due_date, bank_name, reference, notes, paid_at, created_by, money_account_id)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10::timestamptz, now()), $11, $12) RETURNING id`,
      [number, supplier.id, input.method, s3(input.amount), input.chequeNo ?? null, input.chequeDueDate ?? null, input.bankName ?? null,
        input.reference ?? null, input.notes ?? null, input.paidAt ?? null, ctx().userId, money?.id ?? null],
    );
    if (input.method === 'cheque') {
      await registerCheque({
        direction: 'out', sourceType: 'supplier_payment', sourceId: p!.id, sourceNumber: number, chequeNo: input.chequeNo!, bankName: input.bankName,
        dueDate: input.chequeDueDate!, amount: s3(input.amount), supplierId: supplier.id, at: input.paidAt,
      });
    }
    await this.posting.post({
      date: input.paidAt, description: `سند صرف ${number} للمورد ${supplier.name} (${METHOD_LABEL[input.method]}${input.chequeNo ? ` رقم ${input.chequeNo}` : ''})`,
      sourceType: 'supplier_payment', sourceId: p!.id,
      lines: [
        { account: 'AP', debit: input.amount, supplierId: supplier.id, memo: supplier.name },
        { account: money ? { id: money.account_id } : METHOD_ACCOUNT[input.method], credit: input.amount, memo: supplier.name },
      ],
    });
    await audit('create', 'supplier_payment', p!.id, { number, amount: input.amount });
    return this.payment(p!.id);
  }

  payments(f: { supplierId?: string; from?: string; to?: string }) {
    return q(
      `SELECT p.id, p.number, p.method, p.amount, p.cheque_no, p.cheque_due_date, p.bank_name, p.reference, p.notes, p.paid_at,
              s.id AS supplier_id, s.name AS supplier_name, u.full_name AS created_by_name
         FROM supplier_payments p JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.created_by
        WHERE ($1::uuid IS NULL OR p.supplier_id = $1)
          AND ($2::date IS NULL OR p.paid_at >= $2::date)
          AND ($3::date IS NULL OR p.paid_at < $3::date + 1)
        ORDER BY p.paid_at DESC, p.number DESC LIMIT 300`,
      [f.supplierId ?? null, f.from ?? null, f.to ?? null],
    );
  }

  async payment(id: string) {
    const p = await q1(
      `SELECT p.*, s.name AS supplier_name, s.code AS supplier_code, u.full_name AS created_by_name
         FROM supplier_payments p JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.created_by WHERE p.id = $1`,
      [id],
    );
    if (!p) throw notFound('سند الصرف');
    return p;
  }
}
