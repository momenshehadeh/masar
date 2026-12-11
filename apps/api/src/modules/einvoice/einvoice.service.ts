import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { ctx, getPool, q, q1, withTenant } from '../../common/db';
import { AppError, notFound } from '../../common/errors';
import { open, seal } from '../../common/secret-box';
import { config } from '../../config';
import { localDate } from '../accounting/posting.service';
import { buildJoFotaraXml, JoFotaraProvider } from './jofotara';

/** المستند كما يُرسل لنظام الفوترة الوطني */
export interface EInvoiceDocument {
  kind: 'invoice' | 'credit_note';
  number: string;
  uuid: string;
  icv?: number | null;
  originalNumber?: string | null;
  originalUuid?: string | null;
  originalTotal?: string | null;
  reason?: string | null;
  note?: string | null;
  issuedAt: string;
  issuedOn: string;
  pricesIncludeTax?: boolean;
  seller: { name: string; taxNumber: string | null };
  buyer: { name: string; taxNumber: string | null };
  paymentType?: 'cash' | 'credit';
  lines: Array<{ lineNo?: number; name: string; qty: string; unitPrice: string; discount: string; net: string; taxRate: string; tax: string; total: string; taxKind?: string }>;
  totals: { net: string; tax: string; total: string };
}

export interface EInvoiceResult { uuid: string; qr: string }

/** واجهة مزوّد الفوترة الإلكترونية؛ يُختار لكل شركة من إعداداتها (einvoice_settings) */
export interface EInvoiceProvider {
  name: string;
  submit(doc: EInvoiceDocument): Promise<EInvoiceResult>;
}

/** مزوّد تجريبي: لا يتصل بأي جهة — للتطوير والعروض فقط */
export class MockEInvoiceProvider implements EInvoiceProvider {
  name = 'mock';
  async submit(doc: EInvoiceDocument): Promise<EInvoiceResult> {
    const uuid = randomUUID();
    const qr = Buffer.from(JSON.stringify({
      mock: true, seller: doc.seller.name, sellerTaxNo: doc.seller.taxNumber, number: doc.number, date: doc.issuedAt,
      total: doc.totals.total, tax: doc.totals.tax, uuid,
    })).toString('base64');
    return { uuid, qr };
  }
}

export const einvoiceSettingsSchema = z.object({
  provider: z.enum(['mock', 'jofotara', 'off']),
  clientId: z.string().trim().max(200).nullable().optional(),
  secretKey: z.string().trim().max(500).nullable().optional(),
  incomeSource: z.string().trim().max(50).nullable().optional(),
  invoiceFamily: z.enum(['general', 'income', 'special']).optional(),
  cityCode: z.string().trim().regex(/^JO-[A-Z]{2}$/, 'رمز المحافظة مثل JO-AM').optional(),
});

const LINE_SQL = `SELECT l.*, (SELECT kind FROM tax_categories tc WHERE tc.code = l.tax_category_code LIMIT 1) AS tax_kind`;

@Injectable()
export class EInvoiceService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('EInvoice');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  onModuleInit() {
    if (config.einvoiceIntervalMs > 0) this.timer = setInterval(() => this.processAll().catch((e) => this.log.error(e)), config.einvoiceIntervalMs);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async processAll() {
    if (this.running) return;
    this.running = true;
    try {
      const { rows } = await getPool().query(`SELECT id FROM active_tenant_ids() AS id`);
      for (const r of rows) await withTenant(r.id, { userId: null, role: null }, () => this.processTenant());
    } finally {
      this.running = false;
    }
  }

  // ------------------------------ الإعدادات ------------------------------

  private async settingsRow() {
    return q1<any>(`SELECT * FROM einvoice_settings WHERE tenant_id = app_tenant_id()`);
  }

  async settings() {
    const r = await this.settingsRow();
    const t = await q1<any>(`SELECT name, tax_number FROM tenants WHERE id = app_tenant_id()`);
    return {
      provider: r?.provider ?? 'mock', clientId: r?.client_id ?? null, hasSecret: !!r?.secret_key_enc, incomeSource: r?.income_source ?? null,
      invoiceFamily: r?.invoice_family ?? 'general', cityCode: r?.city_code ?? 'JO-AM', nextIcv: r?.next_icv ?? 1,
      sellerName: t.name, sellerTaxNumber: t.tax_number, updatedAt: r?.updated_at ?? null,
    };
  }

  async saveSettings(b: z.infer<typeof einvoiceSettingsSchema>) {
    const cur = await this.settingsRow();
    const secret = b.secretKey ? seal(b.secretKey) : cur?.secret_key_enc ?? null;
    const clientId = b.clientId !== undefined ? b.clientId || null : cur?.client_id ?? null;
    const incomeSource = b.incomeSource !== undefined ? b.incomeSource || null : cur?.income_source ?? null;
    if (b.provider === 'jofotara') {
      const t = await q1<any>(`SELECT tax_number FROM tenants WHERE id = app_tenant_id()`);
      if (!t.tax_number) throw new AppError('TAX_NUMBER_REQUIRED', 'أدخل الرقم الضريبي للشركة أولاً (بيانات الشركة)');
      if (!clientId || !secret || !incomeSource) throw new AppError('JOFOTARA_CREDENTIALS', 'الربط الحقيقي يحتاج Client ID و Secret Key وتسلسل مصدر الدخل');
    }
    await q(
      `INSERT INTO einvoice_settings(tenant_id, provider, client_id, secret_key_enc, income_source, invoice_family, city_code, updated_by, updated_at)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (tenant_id) DO UPDATE SET provider = $1, client_id = $2, secret_key_enc = $3, income_source = $4, invoice_family = $5,
         city_code = $6, updated_by = $7, updated_at = now()`,
      [b.provider, clientId, secret, incomeSource, b.invoiceFamily ?? cur?.invoice_family ?? 'general', b.cityCode ?? cur?.city_code ?? 'JO-AM', ctx().userId],
    );
    await audit('update', 'einvoice_settings', null, { provider: b.provider, clientId, secretChanged: !!b.secretKey, incomeSource });
    return this.settings();
  }

  /** المزوّد المختار للشركة الحالية؛ null = الإرسال موقوف */
  private async provider(): Promise<{ p: EInvoiceProvider | null; sequential: boolean; s: any }> {
    const r = await this.settingsRow();
    if (!r || r.provider === 'mock') return { p: new MockEInvoiceProvider(), sequential: false, s: r };
    if (r.provider === 'off') return { p: null, sequential: false, s: r };
    return {
      p: new JoFotaraProvider({ clientId: r.client_id, secretKey: open(r.secret_key_enc), incomeSource: r.income_source, family: r.invoice_family, cityCode: r.city_code }),
      sequential: true, s: r,
    };
  }

  // ------------------------------ بناء المستندات ------------------------------

  private async seller() {
    return (await q1<any>(`SELECT name, tax_number FROM tenants WHERE id = app_tenant_id()`))!;
  }

  private async invoiceDoc(inv: any, seller: any): Promise<EInvoiceDocument> {
    const lines = await q<any>(`${LINE_SQL} FROM invoice_lines l WHERE l.invoice_id = $1 ORDER BY l.line_no`, [inv.id]);
    return {
      kind: 'invoice', number: inv.number, uuid: inv.id, icv: inv.einvoice_icv, issuedAt: new Date(inv.issued_at).toISOString(), issuedOn: localDate(new Date(inv.issued_at)),
      paymentType: inv.payment_type, pricesIncludeTax: inv.prices_include_tax, note: inv.notes,
      seller: { name: seller.name, taxNumber: seller.tax_number }, buyer: { name: inv.customer_name, taxNumber: inv.customer_tax_number },
      lines: lines.map((l) => ({ lineNo: l.line_no, name: l.product_name, qty: l.qty, unitPrice: l.unit_price, discount: l.discount_amount, net: l.net, taxRate: l.tax_rate, tax: l.tax_amount, total: l.total, taxKind: l.tax_kind })),
      totals: { net: inv.net_total, tax: inv.tax_total, total: inv.total },
    };
  }

  private async creditDoc(r: any, seller: any): Promise<EInvoiceDocument> {
    const lines = await q<any>(`${LINE_SQL} FROM return_lines l WHERE l.return_id = $1 ORDER BY l.line_no`, [r.id]);
    return {
      kind: 'credit_note', number: r.credit_note_number, uuid: r.id, icv: r.einvoice_icv,
      originalNumber: r.original_number, originalUuid: r.original_uuid ?? r.original_invoice_id, originalTotal: r.original_total, reason: r.reason,
      issuedAt: new Date(r.decided_at).toISOString(), issuedOn: localDate(new Date(r.decided_at)),
      paymentType: r.original_payment_type ?? (r.refund_method === 'cash' ? 'cash' : 'credit'), pricesIncludeTax: r.prices_include_tax,
      seller: { name: seller.name, taxNumber: seller.tax_number }, buyer: { name: r.customer_name, taxNumber: r.customer_tax_number },
      lines: lines.map((l) => ({ lineNo: l.line_no, name: l.product_name, qty: l.qty, unitPrice: l.unit_price, discount: '0.000', net: l.net, taxRate: l.tax_rate, tax: l.tax_amount, total: l.total, taxKind: l.tax_kind })),
      totals: { net: r.net_total, tax: r.tax_total, total: r.total },
    };
  }

  private creditSql(where: string) {
    return `SELECT r.*, i.number AS original_number, i.einvoice_uuid AS original_uuid, i.total AS original_total, i.payment_type AS original_payment_type
              FROM returns r LEFT JOIN invoices i ON i.id = r.original_invoice_id WHERE ${where}`;
  }

  /** نص XML كما سيُرسل لجوفوترة — للمراجعة قبل تفعيل الربط */
  async previewXml(kind: 'invoice' | 'return', id: string) {
    const r = await this.settingsRow();
    const seller = await this.seller();
    const s = { incomeSource: r?.income_source ?? '', family: r?.invoice_family ?? 'general', cityCode: r?.city_code ?? 'JO-AM' };
    if (kind === 'invoice') {
      const inv = await q1<any>(`SELECT * FROM invoices WHERE id = $1`, [id]);
      if (!inv) throw notFound('الفاتورة');
      return { xml: buildJoFotaraXml(await this.invoiceDoc(inv, seller), s) };
    }
    const ret = await q1<any>(this.creditSql(`r.id = $1 AND r.status = 'approved'`), [id]);
    if (!ret) throw notFound('الإشعار الدائن');
    return { xml: buildJoFotaraXml(await this.creditDoc(ret, seller), s) };
  }

  // ------------------------------ الإرسال ------------------------------

  /** يرسل الفواتير والإشعارات الدائنة المعلّقة للشركة الحالية */
  async processTenant(limit = 500) {
    const { p, sequential } = await this.provider();
    if (!p) return { sent: 0, failed: 0, provider: 'off' };
    if (sequential) limit = Math.min(limit, 25); // الإرسال الحقيقي بطيء ومحدود بوقت الدالة على Vercel
    const seller = await this.seller();
    let sent = 0; let failed = 0;
    const invoices = await q<any>(
      `SELECT * FROM invoices WHERE einvoice_status IN ('pending', 'failed') AND einvoice_attempts < 10
        ORDER BY issued_at LIMIT $1 FOR UPDATE SKIP LOCKED`, [limit]);
    for (const inv of invoices) {
      if (sequential && inv.einvoice_icv == null) inv.einvoice_icv = await this.nextIcv('invoices', inv.id);
      (await this.send(p, 'invoices', inv.id, await this.invoiceDoc(inv, seller))) ? sent++ : failed++;
    }
    const credits = await q<any>(
      `${this.creditSql(`r.status = 'approved' AND r.einvoice_status IN ('pending', 'failed') AND r.einvoice_attempts < 10`)}
        ORDER BY r.decided_at LIMIT $1 FOR UPDATE OF r SKIP LOCKED`, [limit]);
    for (const r of credits) {
      if (sequential && r.original_invoice_id && !r.original_uuid) {
        // الفاتورة الأصلية لم تُقبل بعد؛ ننتظرها
        continue;
      }
      if (sequential && r.einvoice_icv == null) r.einvoice_icv = await this.nextIcv('returns', r.id);
      (await this.send(p, 'returns', r.id, await this.creditDoc(r, seller))) ? sent++ : failed++;
    }
    return { sent, failed, provider: p.name };
  }

  /** عدّاد الفواتير (ICV) متسلسل لكل شركة، ويُحجز مرة واحدة لكل مستند حتى يُعاد إرساله بنفس الرقم */
  private async nextIcv(table: 'invoices' | 'returns', id: string): Promise<number> {
    const r = await q1<{ icv: number }>(`UPDATE einvoice_settings SET next_icv = next_icv + 1 WHERE tenant_id = app_tenant_id() RETURNING next_icv - 1 AS icv`);
    await q(`UPDATE ${table} SET einvoice_icv = $2 WHERE id = $1`, [id, r!.icv]);
    return r!.icv;
  }

  private async send(p: EInvoiceProvider, table: 'invoices' | 'returns', id: string, doc: EInvoiceDocument): Promise<boolean> {
    try {
      const res = await p.submit(doc);
      await q(`UPDATE ${table} SET einvoice_status = 'accepted', einvoice_uuid = $2, einvoice_qr = $3, einvoice_error = NULL,
                 einvoice_attempts = einvoice_attempts + 1, einvoice_at = now() WHERE id = $1`, [id, res.uuid, res.qr]);
      return true;
    } catch (e: any) {
      await q(`UPDATE ${table} SET einvoice_status = 'failed', einvoice_error = $2, einvoice_attempts = einvoice_attempts + 1 WHERE id = $1`, [id, String(e?.message ?? e).slice(0, 500)]);
      return false;
    }
  }

  async status() {
    const s = await this.settings();
    const counts = await q(
      `SELECT 'invoice' AS kind, einvoice_status AS status, count(*) AS count FROM invoices GROUP BY 2
       UNION ALL SELECT 'credit_note', einvoice_status, count(*) FROM returns WHERE status = 'approved' AND einvoice_status IS NOT NULL GROUP BY 2`,
    );
    const failures = await q(
      `SELECT 'invoice' AS kind, id, number, einvoice_error AS error, einvoice_attempts AS attempts FROM invoices WHERE einvoice_status = 'failed'
       UNION ALL SELECT 'credit_note', id, credit_note_number, einvoice_error, einvoice_attempts FROM returns WHERE einvoice_status = 'failed'
       ORDER BY number DESC LIMIT 20`,
    );
    return { provider: s.provider, counts, failures };
  }
}
