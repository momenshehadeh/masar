import Decimal from 'decimal.js';
import type { EInvoiceDocument, EInvoiceProvider, EInvoiceResult } from './einvoice.service';

/**
 * الربط مع نظام الفوترة الوطني الأردني (JoFotara) — دائرة ضريبة الدخل والمبيعات.
 *
 * بيانات الربط (Client ID و Secret Key و«تسلسل مصدر الدخل») تُستخرج من بوابة جوفوترة نفسها:
 * حساب المكلّف ← «ربط الأجهزة». لا يوجد بيئة تجريبية عامة: كل إرسال ببيانات حقيقية يُنشئ سجلاً ضريبياً حقيقياً.
 *
 * المواصفة مبنية على دليل الربط الرسمي كما طبّقته مكتبات مفتوحة المصدر (jofotara-kit, jafar-albadarneh/jofotara):
 * POST {url}/core/invoices/ بترويسات Client-Id و Secret-Key، والجسم {"invoice": base64(UBL 2.1 XML)}.
 * يجب التحقق من أول فاتورة حقيقية (أسماء حقول الرد ورموز الضريبة) قبل الاعتماد الكامل.
 */

export interface JoFotaraSettings {
  clientId: string;
  secretKey: string;
  incomeSource: string;
  family: 'general' | 'income' | 'special';
  cityCode: string;
  url?: string;
}

export const JOFOTARA_URL = process.env.JOFOTARA_URL ?? 'https://backend.jofotara.gov.jo';

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f6 = (d: Decimal.Value) => new Decimal(d).toFixed(6);
const amt = (tag: string, v: Decimal.Value) => `<cbc:${tag} currencyID="JO">${f6(v)}</cbc:${tag}>`;

/** رمز نوع الفاتورة: 0 + (1 نقدي / 2 ذمم) + (1 دخل / 2 مبيعات عامة / 3 مبيعات خاصة) */
export function typeName(paymentType: 'cash' | 'credit' | undefined, family: JoFotaraSettings['family']) {
  return `0${paymentType === 'credit' ? 2 : 1}${family === 'income' ? 1 : family === 'special' ? 3 : 2}`;
}

/** فئة الضريبة كما يطلبها جوفوترة: S خاضع، Z معفى، O نسبة صفر */
function taxCat(kind: string | undefined, rate: Decimal) {
  if (kind === 'exempt') return 'Z';
  if (kind === 'zero') return 'O';
  return rate.gt(0) ? 'S' : 'O';
}

/**
 * يحوّل السطر لأرقام بدون ضريبة بحيث: الكمية × السعر − الخصم = صافي السطر بالضبط (6 منازل).
 * السعر يُقرّب للأعلى والفرق يذهب للخصم، فلا ينتج خصم سالب.
 */
function lineAmounts(l: EInvoiceDocument['lines'][number], includeTax: boolean) {
  const qty = new Decimal(l.qty);
  const rate = new Decimal(l.taxRate).div(100);
  const net = new Decimal(l.net);
  const discEx = includeTax ? new Decimal(l.discount).div(rate.add(1)) : new Decimal(l.discount);
  const price = net.add(discEx).div(qty).toDecimalPlaces(6, Decimal.ROUND_UP);
  const gross = qty.mul(price).toDecimalPlaces(6);
  const discount = gross.sub(net);
  return { qty, price, gross, discount: Decimal.max(discount, 0), net, tax: new Decimal(l.tax), total: net.add(l.tax), rate: new Decimal(l.taxRate) };
}

export function buildJoFotaraXml(doc: EInvoiceDocument, s: Pick<JoFotaraSettings, 'incomeSource' | 'family' | 'cityCode'>): string {
  const income = s.family === 'income';
  const credit = doc.kind === 'credit_note';
  const lines = doc.lines.map((l) => ({ l, a: lineAmounts(l, !!doc.pricesIncludeTax) }));
  const grossSum = lines.reduce((x, { a }) => x.add(a.gross), new Decimal(0));
  const discSum = lines.reduce((x, { a }) => x.add(a.discount), new Decimal(0));
  const taxSum = income ? new Decimal(0) : lines.reduce((x, { a }) => x.add(a.tax), new Decimal(0));
  const payable = grossSum.sub(discSum).add(taxSum);
  const buyerId = doc.buyer.taxNumber || '0';

  const x: string[] = [];
  x.push('<?xml version="1.0" encoding="UTF-8"?>');
  x.push('<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">');
  x.push('<cbc:ProfileID>reporting:1.0</cbc:ProfileID>');
  x.push(`<cbc:ID>${esc(doc.number)}</cbc:ID>`);
  x.push(`<cbc:UUID>${esc(doc.uuid)}</cbc:UUID>`);
  x.push(`<cbc:IssueDate>${esc(doc.issuedOn)}</cbc:IssueDate>`);
  x.push(`<cbc:InvoiceTypeCode name="${typeName(doc.paymentType, s.family)}">${credit ? 381 : 388}</cbc:InvoiceTypeCode>`);
  if (doc.note) x.push(`<cbc:Note>${esc(doc.note)}</cbc:Note>`);
  x.push('<cbc:DocumentCurrencyCode>JOD</cbc:DocumentCurrencyCode>');
  x.push('<cbc:TaxCurrencyCode>JOD</cbc:TaxCurrencyCode>');
  if (credit) {
    x.push('<cac:BillingReference><cac:InvoiceDocumentReference>');
    x.push(`<cbc:ID>${esc(doc.originalNumber)}</cbc:ID><cbc:UUID>${esc(doc.originalUuid)}</cbc:UUID>`);
    x.push(`<cbc:DocumentDescription>${f6(doc.originalTotal ?? 0)}</cbc:DocumentDescription>`);
    x.push('</cac:InvoiceDocumentReference></cac:BillingReference>');
  }
  x.push(`<cac:AdditionalDocumentReference><cbc:ID>ICV</cbc:ID><cbc:UUID>${doc.icv ?? 0}</cbc:UUID></cac:AdditionalDocumentReference>`);
  x.push('<cac:AccountingSupplierParty><cac:Party>');
  x.push('<cac:PostalAddress><cac:Country><cbc:IdentificationCode>JO</cbc:IdentificationCode></cac:Country></cac:PostalAddress>');
  x.push(`<cac:PartyTaxScheme><cbc:CompanyID>${esc(doc.seller.taxNumber)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`);
  x.push(`<cac:PartyLegalEntity><cbc:RegistrationName>${esc(doc.seller.name)}</cbc:RegistrationName></cac:PartyLegalEntity>`);
  x.push('</cac:Party></cac:AccountingSupplierParty>');
  x.push('<cac:AccountingCustomerParty><cac:Party>');
  x.push(`<cac:PartyIdentification><cbc:ID schemeID="TN">${esc(buyerId)}</cbc:ID></cac:PartyIdentification>`);
  x.push(`<cac:PostalAddress><cbc:CountrySubentityCode>${esc(s.cityCode)}</cbc:CountrySubentityCode><cac:Country><cbc:IdentificationCode>JO</cbc:IdentificationCode></cac:Country></cac:PostalAddress>`);
  x.push(`<cac:PartyTaxScheme><cbc:CompanyID>${esc(buyerId)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`);
  x.push(`<cac:PartyLegalEntity><cbc:RegistrationName>${esc(doc.buyer.name)}</cbc:RegistrationName></cac:PartyLegalEntity>`);
  x.push('</cac:Party></cac:AccountingCustomerParty>');
  x.push(`<cac:SellerSupplierParty><cac:Party><cac:PartyIdentification><cbc:ID>${esc(s.incomeSource)}</cbc:ID></cac:PartyIdentification></cac:Party></cac:SellerSupplierParty>`);
  if (credit) {
    x.push(`<cac:PaymentMeans><cbc:PaymentMeansCode listID="UN/ECE 4461">10</cbc:PaymentMeansCode><cbc:InstructionNote>${esc(doc.reason || 'ارجاع فاتورة')}</cbc:InstructionNote></cac:PaymentMeans>`);
  }
  x.push(`<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReason>discount</cbc:AllowanceChargeReason>${amt('Amount', discSum)}</cac:AllowanceCharge>`);
  if (!income) {
    x.push('<cac:TaxTotal>');
    x.push(amt('TaxAmount', taxSum));
    if (credit) {
      const groups = new Map<string, { cat: string; rate: Decimal; taxable: Decimal; tax: Decimal }>();
      for (const { l, a } of lines) {
        const cat = taxCat(l.taxKind, a.rate);
        const k = `${cat}|${a.rate}`;
        const g = groups.get(k) ?? { cat, rate: a.rate, taxable: new Decimal(0), tax: new Decimal(0) };
        g.taxable = g.taxable.add(a.net); g.tax = g.tax.add(a.tax);
        groups.set(k, g);
      }
      for (const g of groups.values()) {
        x.push(`<cac:TaxSubtotal>${amt('TaxableAmount', g.taxable)}${amt('TaxAmount', g.tax)}<cac:TaxCategory><cbc:ID schemeAgencyID="6" schemeID="UN/ECE 5305">${g.cat}</cbc:ID><cbc:Percent>${g.rate.toString()}</cbc:Percent><cac:TaxScheme><cbc:ID schemeAgencyID="6" schemeID="UN/ECE 5153">VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`);
      }
    }
    x.push('</cac:TaxTotal>');
  }
  x.push('<cac:LegalMonetaryTotal>');
  x.push(amt('TaxExclusiveAmount', grossSum));
  x.push(amt('TaxInclusiveAmount', payable));
  x.push(amt('AllowanceTotalAmount', discSum));
  if (credit) x.push(amt('PrepaidAmount', 0));
  x.push(amt('PayableAmount', payable));
  x.push('</cac:LegalMonetaryTotal>');
  lines.forEach(({ l, a }, i) => {
    x.push('<cac:InvoiceLine>');
    x.push(`<cbc:ID>${l.lineNo ?? i + 1}</cbc:ID>`);
    x.push(`<cbc:InvoicedQuantity unitCode="PCE">${f6(a.qty)}</cbc:InvoicedQuantity>`);
    x.push(amt('LineExtensionAmount', a.net));
    if (!income) {
      const cat = taxCat(l.taxKind, a.rate);
      x.push('<cac:TaxTotal>');
      x.push(amt('TaxAmount', a.tax));
      x.push(amt('RoundingAmount', a.total));
      x.push(`<cac:TaxSubtotal>${credit ? amt('TaxableAmount', a.net) : ''}${amt('TaxAmount', a.tax)}<cac:TaxCategory><cbc:ID schemeAgencyID="6" schemeID="UN/ECE 5305">${cat}</cbc:ID><cbc:Percent>${a.rate.toString()}</cbc:Percent><cac:TaxScheme><cbc:ID schemeAgencyID="6" schemeID="UN/ECE 5153">VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`);
      x.push('</cac:TaxTotal>');
    }
    x.push(`<cac:Item><cbc:Name>${esc(l.name)}</cbc:Name></cac:Item>`);
    x.push(`<cac:Price>${amt('PriceAmount', a.price)}${credit ? '<cbc:BaseQuantity unitCode="C62">1</cbc:BaseQuantity>' : ''}<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReason>DISCOUNT</cbc:AllowanceChargeReason>${amt('Amount', a.discount)}</cac:AllowanceCharge></cac:Price>`);
    x.push('</cac:InvoiceLine>');
  });
  x.push('</Invoice>');
  return x.join('\n');
}

/** يبحث عن مفتاح في الرد بأي مستوى وبغض النظر عن حالة الأحرف */
function findKey(o: any, names: string[], depth = 0): any {
  if (!o || typeof o !== 'object' || depth > 12) return undefined;
  for (const [k, v] of Object.entries(o)) if (names.includes(k.toUpperCase()) && v != null && v !== '') return v;
  for (const v of Object.values(o)) {
    const r = findKey(v, names, depth + 1);
    if (r !== undefined) return r;
  }
  return undefined;
}

export class JoFotaraProvider implements EInvoiceProvider {
  name = 'jofotara';
  constructor(private s: JoFotaraSettings) {}

  async submit(doc: EInvoiceDocument): Promise<EInvoiceResult> {
    const xml = buildJoFotaraXml(doc, this.s);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30_000);
    let status = 0; let text = '';
    try {
      const res = await fetch(new URL('/core/invoices/', this.s.url ?? JOFOTARA_URL), {
        method: 'POST',
        headers: { 'Client-Id': this.s.clientId, 'Secret-Key': this.s.secretKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoice: Buffer.from(xml, 'utf8').toString('base64') }),
        signal: ctl.signal,
      });
      status = res.status; text = await res.text();
    } catch (e: any) {
      throw new Error(`تعذّر الاتصال بنظام الفوترة الوطني: ${e?.name === 'AbortError' ? 'انتهت المهلة' : e?.message ?? e}`);
    } finally {
      clearTimeout(timer);
    }
    if (status === 401 || status === 403) throw new Error('رفض نظام الفوترة بيانات الربط (Client ID أو Secret Key غير صحيح)');
    let body: any = null;
    try { body = JSON.parse(text); } catch { /* ليس JSON */ }
    const qr = findKey(body, ['EINV_QR', 'QRCODE', 'QR_CODE']);
    const st = String(findKey(body, ['EINV_STATUS', 'STATUS']) ?? '').toUpperCase();
    const errors = findKey(body, ['ERRORS']);
    if (status >= 200 && status < 300 && qr && !['NOT_SUBMITTED', 'ERROR', 'REJECT', 'REJECTED'].includes(st)) {
      const uuid = findKey(body, ['EINV_INV_UUID', 'EINV_UUID', 'INV_UUID', 'INVOICE_UUID']);
      return { uuid: typeof uuid === 'string' ? uuid : doc.uuid, qr: String(qr) };
    }
    const msgs = Array.isArray(errors) ? errors.map((e: any) => `${e.EINV_CODE ?? e.code ?? ''} ${e.EINV_MESSAGE ?? e.message ?? JSON.stringify(e)}`.trim()) : [];
    throw new Error(msgs.length ? `رفض نظام الفوترة: ${msgs.join(' | ')}` : `رد غير متوقع من نظام الفوترة (HTTP ${status}): ${text.slice(0, 300)}`);
  }
}
