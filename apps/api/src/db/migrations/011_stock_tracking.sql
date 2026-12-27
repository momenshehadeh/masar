-- =====================================================================
-- متابعة الأصناف: تاريخ الإنتاج، وفهرس لحركات كل صنف (شاشة الحركات وتقرير المخزون).
-- =====================================================================
ALTER TABLE batches ADD COLUMN production_date date;
-- الأصناف التي لا تُتابع بالدفعات: تاريخ الإنتاج يُحفظ على سطر الاستلام
ALTER TABLE stock_document_lines ADD COLUMN production_date date;

CREATE INDEX stock_movements_product ON stock_movements(product_id, created_at);
CREATE INDEX stock_document_lines_product ON stock_document_lines(product_id);
