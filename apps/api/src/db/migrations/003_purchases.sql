-- =====================================================================
-- المشتريات والموردين
-- فاتورة الشراء = مستند استلام (stock_documents type='receipt') مربوط بمورد.
-- ذمم كل مورد تُحسب من قيود حساب AP التي تحمل supplier_id (مثل ذمم العملاء مع customer_id).
-- =====================================================================

CREATE TABLE suppliers (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants(id),
  code               text NOT NULL,
  name               text NOT NULL,
  contact_name       text,
  phone              text,
  tax_number         text,
  address            text,
  payment_terms_days integer NOT NULL DEFAULT 0 CHECK (payment_terms_days >= 0),
  notes              text,
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

ALTER TABLE stock_documents
  ADD COLUMN supplier_id uuid REFERENCES suppliers(id),
  ADD COLUMN due_date date;
ALTER TABLE stock_documents DROP CONSTRAINT stock_documents_type_check;
ALTER TABLE stock_documents ADD CONSTRAINT stock_documents_type_check
  CHECK (type IN ('receipt','load','unload','transfer','adjustment','damage_writeoff','purchase_return'));
CREATE INDEX stock_documents_supplier ON stock_documents(supplier_id) WHERE supplier_id IS NOT NULL;

ALTER TABLE stock_document_lines
  ADD COLUMN tax_rate   numeric(6,3) NOT NULL DEFAULT 0,
  ADD COLUMN tax_amount numeric(18,3) NOT NULL DEFAULT 0;

ALTER TABLE journal_lines ADD COLUMN supplier_id uuid REFERENCES suppliers(id);
CREATE INDEX journal_lines_supplier ON journal_lines(supplier_id) WHERE supplier_id IS NOT NULL;

-- سند صرف لمورد
CREATE TABLE supplier_payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id),
  number          text NOT NULL,
  supplier_id     uuid NOT NULL REFERENCES suppliers(id),
  method          text NOT NULL CHECK (method IN ('cash','cheque','transfer')),
  amount          numeric(18,3) NOT NULL CHECK (amount > 0),
  cheque_no       text,
  cheque_due_date date,
  bank_name       text,
  reference       text,
  notes           text,
  paid_at         timestamptz NOT NULL DEFAULT now(),
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number),
  CHECK (method <> 'cheque' OR (cheque_no IS NOT NULL AND cheque_due_date IS NOT NULL))
);
CREATE INDEX supplier_payments_supplier ON supplier_payments(supplier_id, paid_at);
CREATE TRIGGER supplier_payments_immutable BEFORE UPDATE OR DELETE ON supplier_payments FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- أسطر مستندات المخزون لا تتغير بعد إنشائها (فاتورة الشراء مستند مالي)
CREATE TRIGGER stock_document_lines_immutable BEFORE UPDATE OR DELETE ON stock_document_lines FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['suppliers','supplier_payments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END $$;

-- حساب الشيكات الصادرة للشركات الموجودة (الشركات الجديدة تأخذه من دليل الحسابات الافتراضي).
-- accounts عليه FORCE RLS، فنضبط الشركة لكل إدخال.
DO $$
DECLARE tid uuid;
BEGIN
  FOR tid IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.tenant_id', tid::text, true);
    INSERT INTO accounts(tenant_id, code, name, type, system_key)
    VALUES (tid, '2102', 'شيكات آجلة الدفع', 'liability', 'CHEQUES_PAYABLE')
    ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END $$;
