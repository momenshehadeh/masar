import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { config } from '../../config';
import { getPool, q, withTenant } from '../../common/db';

/** المستند كما يُرسل لنظام الفوترة الوطني */
export interface EInvoiceDocument {
  kind: 'invoice' | 'credit_note';
  number: string;
  originalNumber?: string | null;
  issuedAt: string;
  seller: { name: string; taxNumber: string | null };
  buyer: { name: string; taxNumber: string | null };
  paymentType?: 'cash' | 'credit';
  lines: Array<{ name: string; qty: string; unitPrice: string; discount: string; net: string; taxRate: string; tax: string; total: string }>;
  totals: { net: string; tax: string; total: string };
}

export interface EInvoiceResult { uuid: string; qr: string }

/**
 * واجهة مزوّد الفوترة الإلكترونية. التنفيذ الحقيقي لنظام JoFotara يُكتب كمزوّد منفصل
 * حسب المواصفات الرسمية وبيانات الربط الخاصة بكل شركة، ويُختار من EINVOICE_PROVIDER.
 */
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

@Injectable()
export class EInvoiceService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('EInvoice');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  provider: EInvoiceProvider = new MockEInvoiceProvider();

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

  /** يرسل الفواتير والإشعارات الدائنة المعلّقة للشركة الحالية */
  async processTenant(limit = 500) {
    const seller = (await q(`SELECT name, tax_number FROM tenants WHERE id = app_tenant_id()`))[0];
    let sent = 0; let failed = 0;
    const invoices = await q<any>(
      `SELECT * FROM invoices WHERE einvoice_status IN ('pending', 'failed') AND einvoice_attempts < 10
        ORDER BY issued_at LIMIT $1 FOR UPDATE SKIP LOCKED`, [limit]);
    for (const inv of invoices) {
      const lines = await q<any>(`SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no`, [inv.id]);
      const ok = await this.send('invoices', inv.id, {
        kind: 'invoice', number: inv.number, issuedAt: inv.issued_at.toISOString(), paymentType: inv.payment_type,
        seller: { name: seller.name, taxNumber: seller.tax_number }, buyer: { name: inv.customer_name, taxNumber: inv.customer_tax_number },
        lines: lines.map((l) => ({ name: l.product_name, qty: l.qty, unitPrice: l.unit_price, discount: l.discount_amount, net: l.net, taxRate: l.tax_rate, tax: l.tax_amount, total: l.total })),
        totals: { net: inv.net_total, tax: inv.tax_total, total: inv.total },
      });
      ok ? sent++ : failed++;
    }
    const credits = await q<any>(
      `SELECT r.*, i.number AS original_number FROM returns r LEFT JOIN invoices i ON i.id = r.original_invoice_id
        WHERE r.status = 'approved' AND r.einvoice_status IN ('pending', 'failed') AND r.einvoice_attempts < 10
        ORDER BY r.decided_at LIMIT $1 FOR UPDATE OF r SKIP LOCKED`, [limit]);
    for (const r of credits) {
      const lines = await q<any>(`SELECT * FROM return_lines WHERE return_id = $1 ORDER BY line_no`, [r.id]);
      const ok = await this.send('returns', r.id, {
        kind: 'credit_note', number: r.credit_note_number, originalNumber: r.original_number, issuedAt: r.decided_at.toISOString(),
        seller: { name: seller.name, taxNumber: seller.tax_number }, buyer: { name: r.customer_name, taxNumber: r.customer_tax_number },
        lines: lines.map((l) => ({ name: l.product_name, qty: l.qty, unitPrice: l.unit_price, discount: '0.000', net: l.net, taxRate: l.tax_rate, tax: l.tax_amount, total: l.total })),
        totals: { net: r.net_total, tax: r.tax_total, total: r.total },
      });
      ok ? sent++ : failed++;
    }
    return { sent, failed };
  }

  private async send(table: 'invoices' | 'returns', id: string, doc: EInvoiceDocument): Promise<boolean> {
    try {
      const res = await this.provider.submit(doc);
      await q(`UPDATE ${table} SET einvoice_status = 'accepted', einvoice_uuid = $2, einvoice_qr = $3, einvoice_error = NULL,
                 einvoice_attempts = einvoice_attempts + 1, einvoice_at = now() WHERE id = $1`, [id, res.uuid, res.qr]);
      return true;
    } catch (e: any) {
      await q(`UPDATE ${table} SET einvoice_status = 'failed', einvoice_error = $2, einvoice_attempts = einvoice_attempts + 1 WHERE id = $1`, [id, String(e?.message ?? e).slice(0, 500)]);
      return false;
    }
  }

  status() {
    return q(
      `SELECT 'invoice' AS kind, einvoice_status AS status, count(*) AS count FROM invoices GROUP BY 2
       UNION ALL SELECT 'credit_note', einvoice_status, count(*) FROM returns WHERE status = 'approved' GROUP BY 2`,
    );
  }
}
