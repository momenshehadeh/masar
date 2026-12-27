import { Injectable } from '@nestjs/common';
import { q } from '../../common/db';

/** وحدة الكرتونة للصنف: المسمّاة «كرتون…» إن وُجدت، وإلا أكبر وحدة. يتطلب جدول products باسم p */
export const CARTON_JOIN = `LEFT JOIN LATERAL (
  SELECT name, factor FROM product_units WHERE product_id = p.id AND NOT is_base AND factor > 1
   ORDER BY (name LIKE '%كرتون%') DESC, factor DESC LIMIT 1) big ON true`;

const MAX_MOVEMENTS = 1000;

@Injectable()
export class StockReportsService {
  /**
   * بدون مستودع محدد نستثني مستودع التوالف، فيظهر الإتلاف خروجاً من مخزون البيع.
   * الرصيد بعد الحركة يُحسب من بداية حركات الصنف، ثم تُقتطع المدة المطلوبة.
   */
  async movements(f: { from: string; to: string; warehouseId?: string; productId?: string; direction?: 'in' | 'out' }) {
    const rows = await q(
      `WITH m AS (
         SELECT m.*, ${f.productId ? 'sum(m.qty) OVER (ORDER BY m.created_at, m.id)' : 'NULL::numeric'} AS balance
           FROM stock_movements m JOIN warehouses w ON w.id = m.warehouse_id
          WHERE ($3::uuid IS NULL OR m.product_id = $3)
            AND (m.warehouse_id = $4 OR ($4::uuid IS NULL AND w.type <> 'damaged'))
            AND m.created_at < $2::date + 1
            ${f.productId ? '' : 'AND m.created_at >= $1::date'}
       )
       SELECT m.id::text, m.created_at, m.doc_type, m.doc_id, m.qty, m.balance, m.product_id, p.sku, p.name AS product_name, p.base_unit,
              big.name AS carton_unit, big.factor::text AS carton_factor,
              w.name AS warehouse_name, b.batch_no, b.expiry_date, u.full_name AS user_name,
              coalesce(d.number, i.number, r.number) AS doc_number,
              CASE WHEN m.doc_type IN ('receipt', 'purchase_return') THEN d.supplier_name
                   WHEN m.doc_type IN ('load', 'unload', 'transfer', 'damage_writeoff') THEN CASE WHEN m.qty < 0 THEN tw.name ELSE fw.name END
                   WHEN m.doc_type = 'adjustment' THEN d.notes
                   ELSE c.name END AS party
         FROM m
         JOIN products p ON p.id = m.product_id
         JOIN warehouses w ON w.id = m.warehouse_id
         ${CARTON_JOIN}
         LEFT JOIN batches b ON b.id = m.batch_id
         LEFT JOIN users u ON u.id = m.created_by
         LEFT JOIN stock_documents d ON d.id = m.doc_id
         LEFT JOIN warehouses fw ON fw.id = d.from_warehouse_id
         LEFT JOIN warehouses tw ON tw.id = d.to_warehouse_id
         LEFT JOIN invoices i ON i.id = m.doc_id AND m.doc_type = 'invoice'
         LEFT JOIN returns r ON r.id = m.doc_id AND m.doc_type IN ('return', 'damage', 'invoice_cancel')
         LEFT JOIN customers c ON c.id = coalesce(i.customer_id, r.customer_id)
        WHERE m.created_at >= $1::date
          AND ($5::text IS NULL OR ($5 = 'in' AND m.qty > 0) OR ($5 = 'out' AND m.qty < 0))
        ORDER BY m.created_at DESC, m.id DESC LIMIT ${MAX_MOVEMENTS + 1}`,
      [f.from, f.to, f.productId ?? null, f.warehouseId ?? null, f.direction ?? null],
    );
    return { rows: rows.slice(0, MAX_MOVEMENTS), truncated: rows.length > MAX_MOVEMENTS };
  }

  /**
   * سطر لكل (صنف، دفعة) له رصيد الآن أو حركة خلال المدة.
   * المسحوب: كل ما خرج من المستودع المحدد. لكل المستودعات معاً لا تُحسب التحويلات الداخلية (تحميل، تفريغ، سحب).
   * الفاتورة الملغاة تُطرح من المسحوب.
   */
  report(f: { from: string; to: string; warehouseId?: string }) {
    return q(
      `WITH mv AS (
         SELECT m.product_id, m.batch_id,
                sum(CASE WHEN m.doc_type = 'invoice_cancel' OR (m.qty < 0 AND NOT x.internal) THEN -m.qty ELSE 0 END) AS withdrawn,
                max(m.created_at) FILTER (WHERE m.qty < 0 AND NOT x.internal) AS last_out
           FROM stock_movements m JOIN warehouses w ON w.id = m.warehouse_id
           CROSS JOIN LATERAL (SELECT $3::uuid IS NULL AND m.doc_type IN ('load', 'unload', 'transfer') AS internal) x
          WHERE m.created_at >= $1::date AND m.created_at < $2::date + 1
            AND (m.warehouse_id = $3 OR ($3::uuid IS NULL AND w.type <> 'damaged'))
          GROUP BY 1, 2
       ), bal AS (
         SELECT sb.product_id, sb.batch_id, sum(sb.qty) AS qty
           FROM stock_balances sb JOIN warehouses w ON w.id = sb.warehouse_id
          WHERE sb.qty > 0 AND (sb.warehouse_id = $3 OR ($3::uuid IS NULL AND w.type <> 'damaged'))
          GROUP BY 1, 2
       ), k AS (SELECT product_id, batch_id FROM mv UNION SELECT product_id, batch_id FROM bal)
       SELECT p.id AS product_id, p.sku, p.name AS product_name, p.base_unit, big.name AS carton_unit, big.factor::text AS carton_factor,
              b.batch_no, coalesce(b.production_date, s.production_date) AS production_date,
              mv.last_out AS issued_at, greatest(coalesce(mv.withdrawn, 0), 0) AS withdrawn, coalesce(bal.qty, 0) AS available,
              s.doc_date AS supplied_at, s.supplier_name
         FROM k JOIN products p ON p.id = k.product_id
         ${CARTON_JOIN}
         LEFT JOIN batches b ON b.id = k.batch_id
         LEFT JOIN mv ON mv.product_id = k.product_id AND mv.batch_id IS NOT DISTINCT FROM k.batch_id
         LEFT JOIN bal ON bal.product_id = k.product_id AND bal.batch_id IS NOT DISTINCT FROM k.batch_id
         LEFT JOIN LATERAL (
           SELECT d.doc_date, d.supplier_name, l.production_date
             FROM stock_document_lines l JOIN stock_documents d ON d.id = l.document_id AND d.type = 'receipt'
            WHERE l.product_id = k.product_id AND (k.batch_id IS NULL OR l.batch_id = k.batch_id) AND d.doc_date < $2::date + 1
            ORDER BY d.doc_date DESC LIMIT 1) s ON true
        ORDER BY p.name, b.expiry_date NULLS LAST`,
      [f.from, f.to, f.warehouseId ?? null],
    );
  }
}
