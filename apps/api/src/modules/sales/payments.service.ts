import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { ctx, q, q1 } from '../../common/db';
import { AppError, forbidden, notFound } from '../../common/errors';
import { D, Decimal, s3, sum } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { zOccurredAt } from '../../common/offline';
import { zDate, zNonNeg, zPos, zUuid } from '../../common/zod';
import { PostingService } from '../accounting/posting.service';
import { moneyAccount, registerCheque } from '../finance/finance.service';
import { lockCustomer } from './common';

export const paymentSchema = z.object({
  clientUuid: zUuid,
  customerId: zUuid,
  method: z.enum(['cash', 'cheque', 'transfer']),
  amount: zPos,
  chequeNo: z.string().nullable().optional(),
  chequeDueDate: zDate.nullable().optional(),
  bankName: z.string().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  allocations: z.array(z.object({ invoiceId: zUuid, amount: zPos })).optional(),
  /** الصندوق أو البنك المستلم (للإدارة فقط؛ المندوب يبقى الكاش معه) */
  moneyAccountId: zUuid.nullable().optional(),
  occurredAt: zOccurredAt,
});

export const settlementSchema = z.object({
  repId: zUuid,
  countedCash: zNonNeg,
  notes: z.string().max(500).nullable().optional(),
});

@Injectable()
export class PaymentsService {
  constructor(private posting: PostingService) {}

  /** سند قبض: يوزَّع على الفواتير الآجلة الأقدم استحقاقاً تلقائياً إن لم تُحدد الفواتير */
  async create(input: z.infer<typeof paymentSchema>, opts: { receivedAt?: Date } = {}) {
    const existing = await q1<{ id: string }>(`SELECT id FROM payments WHERE client_uuid = $1`, [input.clientUuid]);
    if (existing) return this.get(existing.id);
    const c = ctx();
    const customer = await lockCustomer(input.customerId);
    const isRep = c.role === 'rep';
    if (isRep && customer.assigned_rep_id && customer.assigned_rep_id !== c.userId) throw forbidden('هذا العميل ليس ضمن عملائك');
    if (!isRep && !['owner', 'accountant'].includes(c.role ?? '')) throw forbidden();
    if (input.method === 'cheque' && (!input.chequeNo || !input.chequeDueDate)) throw new AppError('CHEQUE_DETAILS', 'رقم الشيك وتاريخ الاستحقاق مطلوبان');

    const amount = D(input.amount);
    const open = await q<{ id: string; number: string; outstanding: string }>(
      `SELECT i.id, i.number, i.total - coalesce((SELECT sum(amount) FROM payment_allocations pa WHERE pa.invoice_id = i.id), 0) AS outstanding
         FROM invoices i WHERE i.customer_id = $1 AND i.payment_type = 'credit' AND i.cancelled_at IS NULL
        ORDER BY i.due_date, i.issued_at`,
      [customer.id],
    );
    const openMap = new Map(open.map((o) => [o.id, D(o.outstanding)]));
    let allocations: Array<{ invoiceId: string; amount: Decimal }> = [];
    if (input.allocations?.length) {
      for (const a of input.allocations) {
        const out = openMap.get(a.invoiceId);
        if (!out) throw new AppError('INVOICE_NOT_OPEN', 'الفاتورة غير آجلة أو لا تخص العميل');
        if (D(a.amount).gt(out)) throw new AppError('ALLOCATION_EXCEEDS', 'المبلغ الموزّع أكبر من المتبقي على الفاتورة');
        allocations.push({ invoiceId: a.invoiceId, amount: D(a.amount) });
      }
      if (sum(allocations, (a) => a.amount).gt(amount)) throw new AppError('ALLOCATION_EXCEEDS', 'مجموع التوزيع أكبر من مبلغ السند');
    } else {
      let left = amount;
      for (const o of open) {
        const out = D(o.outstanding);
        if (left.isZero()) break;
        if (out.lte(0)) continue;
        const take = Decimal.min(left, out);
        allocations.push({ invoiceId: o.id, amount: take });
        left = left.sub(take);
      }
    }

    const money = !isRep && input.method !== 'cheque' && input.moneyAccountId
      ? await moneyAccount(input.moneyAccountId, input.method === 'transfer' ? ['bank'] : ['cash', 'bank']) : null;
    const number = await nextNumber(SEQ.payment);
    const p = await q1<{ id: string }>(
      `INSERT INTO payments(tenant_id, number, client_uuid, customer_id, rep_id, method, amount, cheque_no, cheque_due_date, bank_name, notes, received_at, money_account_id)
       VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10, coalesce($11::timestamptz, now()), $12) RETURNING id`,
      [number, input.clientUuid, customer.id, c.userId, input.method, s3(amount), input.chequeNo ?? null, input.chequeDueDate ?? null,
        input.bankName ?? null, input.notes ?? null, opts.receivedAt ?? null, money?.id ?? null],
    );
    for (const a of allocations) {
      await q(`INSERT INTO payment_allocations(tenant_id, payment_id, invoice_id, amount) VALUES (app_tenant_id(), $1, $2, $3)`, [p!.id, a.invoiceId, s3(a.amount)]);
    }
    const debitKey = input.method === 'cheque' ? 'CHEQUES' : input.method === 'transfer' ? 'BANK' : isRep ? 'CASH_REPS' : 'CASH_MAIN';
    const debit = money ? { id: money.account_id } : debitKey;
    if (input.method === 'cheque') {
      await registerCheque({
        direction: 'in', sourceType: 'payment', sourceId: p!.id, sourceNumber: number, chequeNo: input.chequeNo!, bankName: input.bankName,
        dueDate: input.chequeDueDate!, amount: s3(amount), customerId: customer.id, at: opts.receivedAt,
      });
    }
    await this.posting.post({
      date: opts.receivedAt, description: `سند قبض ${number} — ${customer.name}`, sourceType: 'payment', sourceId: p!.id,
      lines: [
        { account: debit, debit: amount, repId: debit === 'CASH_REPS' ? c.userId : null },
        { account: 'AR', credit: amount, customerId: customer.id, repId: isRep ? c.userId : null },
      ],
    });
    if (isRep) {
      await q(`INSERT INTO visits(tenant_id, rep_id, customer_id, outcome, ref_id, visited_at) VALUES (app_tenant_id(), $1, $2, 'collection', $3, coalesce($4::timestamptz, now()))`,
        [c.userId, customer.id, p!.id, opts.receivedAt ?? null]);
    }
    await audit('create', 'payment', p!.id, { number, amount: s3(amount), method: input.method });
    return this.get(p!.id);
  }

  async get(id: string) {
    const p = await q1<any>(
      `SELECT p.*, c.name AS customer_name, u.full_name AS rep_name FROM payments p JOIN customers c ON c.id = p.customer_id JOIN users u ON u.id = p.rep_id WHERE p.id = $1`,
      [id],
    );
    if (!p) throw notFound('السند');
    if (ctx().role === 'rep' && p.rep_id !== ctx().userId) throw forbidden();
    p.allocations = await q(`SELECT pa.invoice_id, i.number, pa.amount FROM payment_allocations pa JOIN invoices i ON i.id = pa.invoice_id WHERE pa.payment_id = $1`, [id]);
    return p;
  }

  list(f: { from?: string; to?: string; customerId?: string; repId?: string; method?: string }) {
    const c = ctx();
    return q(
      `SELECT p.id, p.number, p.received_at, p.method, p.amount, p.cheque_no, p.cheque_due_date, p.customer_id, c.name AS customer_name, u.full_name AS rep_name
         FROM payments p JOIN customers c ON c.id = p.customer_id JOIN users u ON u.id = p.rep_id
        WHERE ($1::date IS NULL OR p.received_at >= $1::date) AND ($2::date IS NULL OR p.received_at < $2::date + 1)
          AND ($3::uuid IS NULL OR p.customer_id = $3) AND ($4::uuid IS NULL OR p.rep_id = $4) AND ($5::text IS NULL OR p.method = $5)
          AND ($6 <> 'rep' OR p.rep_id = $7)
        ORDER BY p.received_at DESC LIMIT 300`,
      [f.from ?? null, f.to ?? null, f.customerId ?? null, f.repId ?? null, f.method ?? null, c.role, c.userId],
    );
  }

  /** ما يجب أن يسلّمه المندوب الآن، مع تفصيل الحركات منذ آخر تسوية */
  async settlementPreview(repId: string) {
    const rep = await q1<{ id: string; full_name: string; role: string }>(`SELECT id, full_name, role FROM users WHERE id = $1`, [repId]);
    if (!rep || rep.role !== 'rep') throw notFound('المندوب');
    const expected = await this.posting.balance('CASH_REPS', { repId });
    const last = await q1<{ settled_at: Date }>(`SELECT settled_at FROM cash_settlements WHERE rep_id = $1 ORDER BY settled_at DESC LIMIT 1`, [repId]);
    const breakdown = await q(
      `SELECT je.source_type, count(*) AS count, sum(jl.debit) AS debit, sum(jl.credit) AS credit
         FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'CASH_REPS'
        WHERE jl.rep_id = $1 AND je.source_type <> 'settlement' AND ($2::timestamptz IS NULL OR je.entry_date > $2)
        GROUP BY je.source_type`,
      [repId, last?.settled_at ?? null],
    );
    return { repId, repName: rep.full_name, expectedCash: s3(expected), lastSettlementAt: last?.settled_at ?? null, breakdown };
  }

  /** تسوية الكاش: المندوب يسلّم النقد، وأي فرق يُسجَّل عجزاً أو زيادة ويتطلب ملاحظة */
  async settle(input: z.infer<typeof settlementSchema>, opts: { at?: Date } = {}) {
    const c = ctx();
    if (!['owner', 'accountant', 'supervisor'].includes(c.role ?? '')) throw forbidden();
    // قفل استشاري على المندوب يمنع تسويتين متزامنتين
    await q(`SELECT pg_advisory_xact_lock(hashtext('settle:' || $1))`, [input.repId]);
    const preview = await this.settlementPreview(input.repId);
    const expected = D(preview.expectedCash);
    const counted = D(input.countedCash);
    const diff = counted.sub(expected);
    if (!diff.isZero() && !input.notes?.trim()) throw new AppError('NOTE_REQUIRED', `يوجد فرق ${diff.toFixed(3)} دينار — يجب كتابة ملاحظة توضح السبب`);
    const number = await nextNumber(SEQ.settlement);
    const s = await q1<{ id: string }>(
      `INSERT INTO cash_settlements(tenant_id, number, rep_id, expected_cash, counted_cash, difference, notes, settled_by, settled_at)
       VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7, coalesce($8::timestamptz, now())) RETURNING id`,
      [number, input.repId, s3(expected), s3(counted), s3(diff), input.notes?.trim() || null, c.userId, opts.at ?? null],
    );
    await this.posting.post({
      date: opts.at, description: `تسوية نقدية ${number} — ${preview.repName}`, sourceType: 'settlement', sourceId: s!.id,
      lines: [
        { account: 'CASH_MAIN', debit: counted },
        { account: 'CASH_REPS', credit: expected.gt(0) ? expected : 0, debit: expected.lt(0) ? expected.abs() : 0, repId: input.repId },
        diff.lt(0) ? { account: 'CASH_SHORT', debit: diff.abs(), repId: input.repId } : { account: 'CASH_OVER', credit: diff, repId: input.repId },
      ],
    });
    await audit('create', 'settlement', s!.id, { number, expected: s3(expected), counted: s3(counted) });
    return q1(`SELECT s.*, u.full_name AS rep_name FROM cash_settlements s JOIN users u ON u.id = s.rep_id WHERE s.id = $1`, [s!.id]);
  }

  listSettlements(repId?: string) {
    return q(
      `SELECT s.*, u.full_name AS rep_name, b.full_name AS settled_by_name FROM cash_settlements s JOIN users u ON u.id = s.rep_id JOIN users b ON b.id = s.settled_by
        WHERE ($1::uuid IS NULL OR s.rep_id = $1) ORDER BY s.settled_at DESC LIMIT 200`,
      [repId ?? null],
    );
  }
}
