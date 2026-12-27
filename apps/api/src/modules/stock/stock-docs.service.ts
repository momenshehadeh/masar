import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { ctx, q, q1 } from '../../common/db';
import { AppError, forbidden, notFound } from '../../common/errors';
import { D, Decimal, Num, r3, r6, s3, s6, sum } from '../../common/money';
import { nextNumber, SEQ } from '../../common/sequences';
import { zDate, zNonNeg, zNum, zPos, zUuid } from '../../common/zod';
import { PostingService } from '../accounting/posting.service';
import { StockService, Warehouse } from './stock.service';
import { resolveUnit, toBase } from './units';

const line = z.object({ productId: zUuid, unitId: zUuid.optional(), qty: zPos });

/**
 * استلام بضاعة = فاتورة شراء. مع supplierId تُربط بمورد مسجّل (ذممه وكشف حسابه واستحقاقها).
 * الضريبة تُحسب لكل سطر من فئة ضريبة الصنف، إلا إذا أُرسلت inputTax كمبلغ إجمالي (الطريقة القديمة).
 */
export const receiptSchema = z.object({
  warehouseId: zUuid,
  supplierId: zUuid.optional(),
  supplierName: z.string().min(1).optional(),
  reference: z.string().optional(),
  notes: z.string().optional(),
  inputTax: zNonNeg.optional(),
  docDate: z.string().datetime().optional(),
  dueDate: zDate.optional(),
  lines: z.array(line.extend({ unitCost: zNonNeg, batchNo: z.string().optional(), expiryDate: zDate.optional(), productionDate: zDate.optional() })).min(1),
}).refine((v) => v.supplierId || v.supplierName, { message: 'المورد مطلوب', path: ['supplierId'] });

/** مرتجع مشتريات: إرجاع بضاعة للمورد بسعر الشراء، ينقص المخزون وذمته */
export const purchaseReturnSchema = z.object({
  supplierId: zUuid,
  warehouseId: zUuid,
  purchaseId: zUuid.optional(),
  reference: z.string().optional(),
  notes: z.string().min(1, 'سبب الإرجاع مطلوب'),
  docDate: z.string().datetime().optional(),
  lines: z.array(line.extend({ unitCost: zNonNeg.optional(), batchId: zUuid.optional() })).min(1),
});

export const transferSchema = z.object({
  type: z.enum(['load', 'unload', 'transfer', 'damage_writeoff']),
  fromWarehouseId: zUuid,
  toWarehouseId: zUuid.optional(),
  notes: z.string().optional(),
  docDate: z.string().datetime().optional(),
  lines: z.array(line).min(1),
});

export const adjustmentSchema = z.object({
  warehouseId: zUuid,
  notes: z.string().min(1, 'سبب التسوية مطلوب'),
  lines: z.array(z.object({ productId: zUuid, unitId: zUuid.optional(), qty: zNum.refine((v) => Number(v) !== 0, 'الفرق لا يمكن أن يكون صفراً') })).min(1),
});

/** مستندات المخزون: استلام بضاعة، تحميل وتفريغ السيارة، تحويل، إتلاف، تسوية جرد */
@Injectable()
export class StockDocsService {
  constructor(private stock: StockService, private posting: PostingService) {}

  async receipt(input: z.infer<typeof receiptSchema>) {
    const wh = await this.stock.warehouse(input.warehouseId);
    // المستودع الثانوي ليس له مورد: بضاعته تأتي سحباً من المستودع الرئيسي
    if (wh.type !== 'main') throw new AppError('WAREHOUSE_TYPE', 'استلام البضاعة من المورد يكون على المستودع الرئيسي. المستودع الثانوي يُعبّأ بسحب من الرئيسي');
    const supplier = input.supplierId ? await lockSupplier(input.supplierId) : null;
    const supplierName = supplier?.name ?? input.supplierName!;
    const number = await nextNumber(SEQ.receipt);
    const doc = await this.insertDoc('receipt', number, null, wh.id, { ...input, supplierName });
    let total = D(0);
    let lineTax = D(0);
    for (const l of sortByProduct(input.lines)) {
      const u = await resolveUnit(l.productId, l.unitId);
      const baseQty = toBase(l.qty, u.factor);
      const baseCost = r6(D(l.unitCost).div(u.factor));
      let batchId: string | null = null;
      if (l.productionDate && l.expiryDate && l.productionDate > l.expiryDate) throw new AppError('DATES_INVALID', `تاريخ الإنتاج بعد تاريخ الانتهاء للصنف ${u.productName}`);
      if (u.trackBatches) {
        if (!l.batchNo || !l.expiryDate) throw new AppError('BATCH_REQUIRED', `رقم الدفعة وتاريخ الانتهاء مطلوبان للصنف ${u.productName}`);
        batchId = await this.stock.upsertBatch(u.productId, l.batchNo, l.expiryDate, l.productionDate);
      }
      const amount = r3(D(l.qty).mul(l.unitCost));
      const tax = r3(amount.mul(u.taxRate).div(100));
      await this.stock.costIn(u.productId, baseQty, baseCost);
      await this.stock.add(wh.id, u.productId, batchId, baseQty, baseCost, { type: 'receipt', id: doc.id });
      await this.insertLine(doc.id, u.productId, u.unitId, l.qty, baseQty, baseCost, batchId, u.taxRate, tax, l.productionDate);
      total = total.add(amount);
      lineTax = lineTax.add(tax);
    }
    const tax = input.inputTax !== undefined ? r3(input.inputTax) : lineTax;
    const dueDate = input.dueDate ?? (supplier ? addDays(input.docDate, supplier.payment_terms_days) : null);
    await q(`UPDATE stock_documents SET total_cost = $2, input_tax = $3, supplier_id = $4, due_date = $5 WHERE id = $1`,
      [doc.id, s3(total), s3(tax), supplier?.id ?? null, dueDate]);
    await this.posting.post({
      date: input.docDate, description: `فاتورة شراء ${number} من ${supplierName}${input.reference ? ` (${input.reference})` : ''}`, sourceType: 'receipt', sourceId: doc.id,
      lines: [
        { account: 'INVENTORY', debit: total, warehouseId: wh.id },
        { account: 'GST_INPUT', debit: tax },
        { account: 'AP', credit: total.add(tax), supplierId: supplier?.id ?? null, memo: supplierName },
      ],
    });
    await audit('create', 'stock_document', doc.id, { type: 'receipt', number });
    return this.get(doc.id);
  }

  async purchaseReturn(input: z.infer<typeof purchaseReturnSchema>) {
    const wh = await this.stock.warehouse(input.warehouseId);
    if (!StockService.valued(wh) || wh.type === 'van') throw new AppError('WAREHOUSE_TYPE', 'الإرجاع للمورد يكون من مستودع رئيسي أو فرعي');
    const supplier = await lockSupplier(input.supplierId);
    if (input.purchaseId) {
      const p = await q1<{ supplier_id: string | null }>(`SELECT supplier_id FROM stock_documents WHERE id = $1 AND type = 'receipt'`, [input.purchaseId]);
      if (!p || p.supplier_id !== supplier.id) throw new AppError('PURCHASE_INVALID', 'فاتورة الشراء لا تخص هذا المورد');
    }
    const number = await nextNumber(SEQ.purchase_return);
    const doc = await this.insertDoc('purchase_return', number, wh.id, null, { ...input, supplierName: supplier.name });
    let credit = D(0);   // ما يخصمه المورد من ذمته قبل الضريبة
    let cost = D(0);     // تكلفة البضاعة الخارجة بالمتوسط
    let tax = D(0);
    for (const l of sortByProduct(input.lines)) {
      const u = await resolveUnit(l.productId, l.unitId);
      const baseQty = toBase(l.qty, u.factor);
      const avg = await this.stock.costOut(u.productId, baseQty);
      await this.stock.removeFEFO(wh.id, u.productId, baseQty, avg, { type: 'purchase_return', id: doc.id }, { productName: u.productName, ...(l.batchId ? { batchId: l.batchId } : {}) });
      const price = l.unitCost !== undefined ? r6(D(l.unitCost).div(u.factor)) : avg;
      const amount = r3(baseQty.mul(price));
      const lt = r3(amount.mul(u.taxRate).div(100));
      await this.insertLine(doc.id, u.productId, u.unitId, l.qty, baseQty.neg(), price, l.batchId ?? null, u.taxRate, lt);
      credit = credit.add(amount);
      cost = cost.add(r3(baseQty.mul(avg)));
      tax = tax.add(lt);
    }
    const diff = credit.sub(cost);   // موجب = المورد ردّ أكثر من التكلفة
    await q(`UPDATE stock_documents SET total_cost = $2, input_tax = $3, supplier_id = $4, reference = coalesce(reference, $5) WHERE id = $1`,
      [doc.id, s3(credit), s3(tax), supplier.id, input.purchaseId ? (await q1<{ number: string }>(`SELECT number FROM stock_documents WHERE id = $1`, [input.purchaseId]))!.number : null]);
    await this.posting.post({
      date: input.docDate, description: `مرتجع مشتريات ${number} إلى ${supplier.name}`, sourceType: 'purchase_return', sourceId: doc.id,
      lines: [
        { account: 'AP', debit: credit.add(tax), supplierId: supplier.id, memo: supplier.name },
        { account: 'INVENTORY', credit: cost, warehouseId: wh.id },
        { account: 'GST_INPUT', credit: tax },
        diff.gte(0) ? { account: 'INVENTORY_VARIANCE', credit: diff } : { account: 'INVENTORY_VARIANCE', debit: diff.abs() },
      ],
    });
    await audit('create', 'stock_document', doc.id, { type: 'purchase_return', number });
    return this.get(doc.id);
  }

  async transfer(input: z.infer<typeof transferSchema>) {
    const from = await this.stock.warehouse(input.fromWarehouseId);
    let to: Warehouse;
    if (input.type === 'damage_writeoff') {
      to = input.toWarehouseId ? await this.stock.warehouse(input.toWarehouseId) : await this.stock.damagedWarehouse();
      if (to.type !== 'damaged') throw new AppError('WAREHOUSE_TYPE', 'الإتلاف يكون إلى مستودع التوالف');
      if (from.type === 'damaged') throw new AppError('WAREHOUSE_TYPE', 'البضاعة في مستودع التوالف أصلاً');
    } else {
      if (!input.toWarehouseId) throw new AppError('VALIDATION', 'المستودع المستلم مطلوب');
      to = await this.stock.warehouse(input.toWarehouseId);
      if (to.type === 'damaged' || from.type === 'damaged') throw new AppError('WAREHOUSE_TYPE', 'استخدم مستند الإتلاف للتحويل لمستودع التوالف');
      if (input.type === 'load' && !(from.type !== 'van' && to.type === 'van')) throw new AppError('WAREHOUSE_TYPE', 'التحميل يكون من مستودع إلى سيارة');
      if (input.type === 'unload' && !(from.type === 'van' && to.type !== 'van')) throw new AppError('WAREHOUSE_TYPE', 'التفريغ يكون من سيارة إلى مستودع');
    }
    const seq = SEQ[input.type];
    const number = await nextNumber(seq);
    const doc = await this.insertDoc(input.type, number, from.id, to.id, input);
    let lossTotal = D(0);
    for (const l of sortByProduct(input.lines)) {
      const u = await resolveUnit(l.productId, l.unitId);
      const baseQty = toBase(l.qty, u.factor);
      const { cost } = await this.stock.transfer(from, to, u.productId, baseQty, { type: input.type, id: doc.id }, u.productName);
      await this.insertLine(doc.id, u.productId, u.unitId, l.qty, baseQty, cost.isZero() ? D(0) : r6(cost.div(baseQty)), null);
      lossTotal = lossTotal.add(cost);
    }
    if (input.type === 'damage_writeoff') {
      await q(`UPDATE stock_documents SET total_cost = $2 WHERE id = $1`, [doc.id, s3(lossTotal)]);
      await this.posting.post({
        date: input.docDate, description: `إتلاف بضاعة ${number} من ${from.name}`, sourceType: 'damage_writeoff', sourceId: doc.id,
        lines: [
          { account: 'DAMAGE_LOSS', debit: lossTotal, warehouseId: from.id },
          { account: 'INVENTORY', credit: lossTotal, warehouseId: from.id },
        ],
      });
    }
    await audit('create', 'stock_document', doc.id, { type: input.type, number });
    return this.get(doc.id);
  }

  async adjustment(input: z.infer<typeof adjustmentSchema>) {
    const wh = await this.stock.warehouse(input.warehouseId);
    if (!StockService.valued(wh)) throw new AppError('WAREHOUSE_TYPE', 'لا تسوية على مستودع التوالف');
    const number = await nextNumber(SEQ.adjustment);
    const doc = await this.insertDoc('adjustment', number, wh.id, wh.id, input);
    let net = D(0);
    for (const l of sortByProduct(input.lines)) {
      const u = await resolveUnit(l.productId, l.unitId);
      const delta = toBase(l.qty, u.factor);
      if (delta.gt(0)) {
        const avg = await this.stock.currentAvgCost(u.productId);
        await this.stock.costIn(u.productId, delta, avg);
        await this.stock.add(wh.id, u.productId, null, delta, avg, { type: 'adjustment', id: doc.id });
        await this.insertLine(doc.id, u.productId, u.unitId, l.qty, delta, avg, null);
        net = net.add(r3(delta.mul(avg)));
      } else {
        const qty = delta.abs();
        const avg = await this.stock.costOut(u.productId, qty);
        await this.stock.removeFEFO(wh.id, u.productId, qty, avg, { type: 'adjustment', id: doc.id }, { productName: u.productName });
        await this.insertLine(doc.id, u.productId, u.unitId, l.qty, delta, avg, null);
        net = net.sub(r3(qty.mul(avg)));
      }
    }
    await q(`UPDATE stock_documents SET total_cost = $2 WHERE id = $1`, [doc.id, s3(net)]);
    await this.posting.post({
      description: `تسوية جرد ${number} — ${input.notes}`, sourceType: 'adjustment', sourceId: doc.id,
      lines: net.gte(0)
        ? [{ account: 'INVENTORY', debit: net, warehouseId: wh.id }, { account: 'INVENTORY_VARIANCE', credit: net }]
        : [{ account: 'INVENTORY_VARIANCE', debit: net.abs() }, { account: 'INVENTORY', credit: net.abs(), warehouseId: wh.id }],
    });
    await audit('create', 'stock_document', doc.id, { type: 'adjustment', number });
    return this.get(doc.id);
  }

  async list(f: { type?: string; warehouseId?: string; limit?: number }) {
    return q(
      `SELECT d.id, d.number, d.type, d.doc_date, d.supplier_name, d.total_cost, d.notes,
              fw.name AS from_warehouse, tw.name AS to_warehouse, u.full_name AS created_by_name
         FROM stock_documents d
         LEFT JOIN warehouses fw ON fw.id = d.from_warehouse_id
         LEFT JOIN warehouses tw ON tw.id = d.to_warehouse_id
         LEFT JOIN users u ON u.id = d.created_by
        WHERE ($1::text IS NULL OR d.type = $1) AND ($2::uuid IS NULL OR d.from_warehouse_id = $2 OR d.to_warehouse_id = $2)
        ORDER BY d.doc_date DESC, d.number DESC LIMIT $3`,
      [f.type ?? null, f.warehouseId ?? null, f.limit ?? 500],
    );
  }

  async get(id: string) {
    const d = await q1(
      `SELECT d.*, fw.name AS from_warehouse, tw.name AS to_warehouse, s.code AS supplier_code, u.full_name AS created_by_name
         FROM stock_documents d
         LEFT JOIN warehouses fw ON fw.id = d.from_warehouse_id LEFT JOIN warehouses tw ON tw.id = d.to_warehouse_id
         LEFT JOIN suppliers s ON s.id = d.supplier_id LEFT JOIN users u ON u.id = d.created_by WHERE d.id = $1`,
      [id],
    );
    if (!d) throw notFound('المستند');
    const lines = await q(
      `SELECT l.product_id, p.sku, p.name AS product_name, u.name AS unit_name, l.qty, l.base_qty, l.unit_cost, l.tax_rate, l.tax_amount,
              round(abs(l.base_qty) * l.unit_cost, 3) AS amount, b.batch_no, b.expiry_date,
              coalesce(l.production_date, b.production_date) AS production_date
         FROM stock_document_lines l JOIN products p ON p.id = l.product_id JOIN product_units u ON u.id = l.unit_id
         LEFT JOIN batches b ON b.id = l.batch_id WHERE l.document_id = $1 ORDER BY p.name`,
      [id],
    );
    return { ...d, lines };
  }

  /** المندوب لا يحمّل/يفرّغ سيارته بنفسه — أمين المستودع أو المشرف */
  assertNotRep() {
    if (ctx().role === 'rep') throw forbidden();
  }

  private async insertDoc(type: string, number: string, fromId: string | null, toId: string | null, input: any) {
    return (await q1<{ id: string }>(
      `INSERT INTO stock_documents(tenant_id, number, type, from_warehouse_id, to_warehouse_id, supplier_name, reference, notes, doc_date, created_by)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, coalesce($8::timestamptz, now()), $9) RETURNING id`,
      [number, type, fromId, toId, input.supplierName ?? null, input.reference ?? null, input.notes ?? null, input.docDate ?? null, ctx().userId],
    ))!;
  }

  private async insertLine(docId: string, productId: string, unitId: string, qty: string, baseQty: Decimal, unitCost: Decimal, batchId: string | null,
    taxRate: Num = 0, taxAmount: Num = 0, productionDate: string | null = null) {
    await q(
      `INSERT INTO stock_document_lines(tenant_id, document_id, product_id, unit_id, qty, base_qty, unit_cost, batch_id, tax_rate, tax_amount, production_date)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [docId, productId, unitId, qty, s3(baseQty), s6(unitCost), batchId, String(taxRate), s3(taxAmount), productionDate],
    );
  }
}

/** يقفل المورد لمنع تعارض عمليتين متزامنتين على ذمته */
export async function lockSupplier(id: string) {
  const s = await q1<{ id: string; name: string; payment_terms_days: number; is_active: boolean }>(
    `SELECT id, name, payment_terms_days, is_active FROM suppliers WHERE id = $1 FOR UPDATE`, [id]);
  if (!s) throw notFound('المورد');
  if (!s.is_active) throw new AppError('SUPPLIER_INACTIVE', `المورد ${s.name} موقوف`);
  return s;
}

/** تاريخ الاستحقاق = تاريخ المستند + أيام السداد (بتوقيت عمّان) */
function addDays(date: string | undefined, days: number): string {
  const base = date ? new Date(date) : new Date();
  const local = new Date(base.toLocaleString('en-US', { timeZone: 'Asia/Amman' }));
  local.setDate(local.getDate() + days);
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
}

/** ترتيب ثابت للأقفال يمنع الـ deadlock بين معاملتين متزامنتين */
export function sortByProduct<T extends { productId: string }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => a.productId.localeCompare(b.productId));
}
export { sum };
