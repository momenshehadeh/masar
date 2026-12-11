import { Injectable } from '@nestjs/common';
import { config } from '../../config';
import { ctx, q, q1 } from '../../common/db';
import { AppError } from '../../common/errors';
import { D, Decimal, Num, r3, s3, sum } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { AccountKey } from './chart';

/**
 * مستندات المندوب التي تصل متأخرة من التطبيق (بدون إنترنت):
 * إن كان تاريخها داخل شهر مقفل تُرحَّل في أول يوم مفتوح بدل رفضها، ويبقى تاريخ المستند الأصلي عليه.
 * باقي الحركات (من الإدارة: قيد يدوي، مصروف، تحويل، شيك، شراء، سند…) تُرفض لأن المستخدم هو من اختار التاريخ.
 */
const SHIFTABLE = new Set(['invoice', 'payment', 'return', 'damage', 'settlement']);

export const localDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(d);

export interface PostLine {
  account: AccountKey | { id: string };
  debit?: Num;
  credit?: Num;
  customerId?: string | null;
  supplierId?: string | null;
  repId?: string | null;
  warehouseId?: string | null;
  memo?: string;
}

export interface PostEntry {
  date?: Date | string;
  description: string;
  sourceType: string;
  sourceId?: string | null;
  lines: PostLine[];
}

/**
 * خدمة الترحيل المحاسبي: كل عملية مالية أو مخزنية تمر من هنا.
 * تتحقق من التوازن قبل الإدخال، وقاعدة البيانات تتحقق مرة ثانية عند نهاية المعاملة.
 */
@Injectable()
export class PostingService {
  private cache = new Map<string, Map<string, string>>();

  async accountId(key: AccountKey): Promise<string> {
    const tid = ctx().tenantId;
    let m = this.cache.get(tid);
    if (!m) {
      m = new Map();
      for (const r of await q<{ id: string; system_key: string }>(`SELECT id, system_key FROM accounts WHERE system_key IS NOT NULL`)) m.set(r.system_key, r.id);
      this.cache.set(tid, m);
    }
    const id = m.get(key);
    if (!id) throw new AppError('ACCOUNT_MISSING', `الحساب النظامي ${key} غير معرّف في دليل الحسابات`, 500);
    return id;
  }

  async post(e: PostEntry): Promise<{ id: string; number: string } | null> {
    const lines = e.lines
      .map((l) => ({ ...l, debit: r3(l.debit ?? 0), credit: r3(l.credit ?? 0) }))
      .filter((l) => !l.debit.isZero() || !l.credit.isZero());
    if (lines.length === 0) return null;
    for (const l of lines) {
      if (l.debit.isNeg() || l.credit.isNeg()) throw new AppError('JOURNAL_NEGATIVE', 'مبلغ سالب في القيد', 500);
    }
    const dr = sum(lines, (l) => l.debit);
    const cr = sum(lines, (l) => l.credit);
    if (!dr.eq(cr)) throw new AppError('JOURNAL_UNBALANCED', `قيد غير متوازن (${dr} ≠ ${cr})`, 500);

    let date = e.date ? new Date(e.date) : new Date();
    let description = e.description;
    const lock = (await q1<{ d: string | null }>(`SELECT books_locked_until(app_tenant_id())::text AS d`))!.d;
    if (lock) {
      const day = localDate(date);
      if (day <= lock) {
        if (!(SHIFTABLE.has(e.sourceType) && ctx().role === 'rep')) {
          throw new AppError('PERIOD_CLOSED', `الحسابات مقفلة حتى ${lock}؛ لا يمكن تسجيل حركة بتاريخ ${day}. اختر تاريخاً بعد الإقفال، أو اطلب من المالك إعادة فتح الشهر`, 409);
        }
        date = new Date((await q1<{ t: string }>(`SELECT (($1::date + 1)::timestamp AT TIME ZONE '${config.timezone}')::text AS t`, [lock]))!.t);
        description = `${description} (تاريخ المستند ${day} في فترة مقفلة)`;
      }
    }

    const number = await nextNumber(SEQ.journal);
    const entry = await q1<{ id: string }>(
      `INSERT INTO journal_entries(tenant_id, number, entry_date, description, source_type, source_id, created_by)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6) RETURNING id`,
      [number, date, description, e.sourceType, e.sourceId ?? null, ctx().userId],
    );
    for (const l of lines) {
      // نفس الحساب قد يُمرّر مدين ودائن معاً (نادراً) — نقسمه لسطرين
      const parts: Array<[Decimal, Decimal]> = [];
      if (!l.debit.isZero()) parts.push([l.debit, D(0)]);
      if (!l.credit.isZero()) parts.push([D(0), l.credit]);
      const accountId = typeof l.account === 'string' ? await this.accountId(l.account) : l.account.id;
      for (const [d, c] of parts) {
        await q(
          `INSERT INTO journal_lines(tenant_id, entry_id, account_id, debit, credit, customer_id, supplier_id, rep_id, warehouse_id, memo)
           VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [entry!.id, accountId, s3(d), s3(c), l.customerId ?? null, l.supplierId ?? null, l.repId ?? null, l.warehouseId ?? null, l.memo ?? null],
        );
      }
    }
    return { id: entry!.id, number };
  }

  /** رصيد حساب (مدين − دائن) مع فلاتر اختيارية */
  async balance(key: AccountKey, f: { customerId?: string; repId?: string } = {}): Promise<Decimal> {
    const id = await this.accountId(key);
    const r = await q1<{ b: string }>(
      `SELECT coalesce(sum(debit - credit), 0) AS b FROM journal_lines
       WHERE account_id = $1 AND ($2::uuid IS NULL OR customer_id = $2) AND ($3::uuid IS NULL OR rep_id = $3)`,
      [id, f.customerId ?? null, f.repId ?? null],
    );
    return D(r!.b);
  }

  clearCache() {
    this.cache.clear();
  }
}
