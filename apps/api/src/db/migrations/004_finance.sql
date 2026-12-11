-- =====================================================================
-- المالية: الصناديق والبنوك، دفتر الشيكات، المصاريف، التحويلات بين الحسابات
-- =====================================================================

-- الصناديق والحسابات البنكية: كل واحد مربوط بحساب في دليل الحسابات
CREATE TABLE money_accounts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  kind       text NOT NULL CHECK (kind IN ('cash','bank')),
  name       text NOT NULL,
  bank_name  text,
  account_no text,
  iban       text,
  account_id uuid NOT NULL UNIQUE REFERENCES accounts(id),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

-- دفتر الشيكات: الواردة من العملاء والصادرة للموردين. السند الأصلي لا يتغير؛ الحالة تتغير هنا فقط.
CREATE TABLE cheques (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id),
  direction        text NOT NULL CHECK (direction IN ('in','out')),
  source_type      text NOT NULL CHECK (source_type IN ('payment','supplier_payment')),
  source_id        uuid NOT NULL,
  source_number    text NOT NULL,
  cheque_no        text NOT NULL,
  bank_name        text,
  due_date         date NOT NULL,
  amount           numeric(18,3) NOT NULL CHECK (amount > 0),
  customer_id      uuid REFERENCES customers(id),
  supplier_id      uuid REFERENCES suppliers(id),
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','cleared','bounced')),
  status_at        timestamptz,
  status_note      text,
  money_account_id uuid REFERENCES money_accounts(id),
  decided_by       uuid REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_type, source_id),
  CHECK ((direction = 'in' AND customer_id IS NOT NULL) OR (direction = 'out' AND supplier_id IS NOT NULL))
);
CREATE INDEX cheques_status_due ON cheques(tenant_id, status, due_date);

-- بعد التحصيل أو الارتداد لا تتغير حالة الشيك
CREATE OR REPLACE FUNCTION cheques_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'IMMUTABLE: cheque % already %', OLD.cheque_no, OLD.status;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status','status_at','status_note','money_account_id','decided_by'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','status_at','status_note','money_account_id','decided_by']) THEN
    RAISE EXCEPTION 'IMMUTABLE: cheque details cannot be modified';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cheques_guard BEFORE UPDATE ON cheques FOR EACH ROW EXECUTE FUNCTION cheques_guard_update();
CREATE TRIGGER cheques_no_delete BEFORE DELETE ON cheques FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- المصاريف: تُدفع من صندوق/بنك أو من كاش مندوب. لا تُحذف؛ تُلغى بقيد عكسي.
CREATE TABLE expenses (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id),
  number           text NOT NULL,
  expense_date     timestamptz NOT NULL DEFAULT now(),
  account_id       uuid NOT NULL REFERENCES accounts(id),
  amount           numeric(18,3) NOT NULL CHECK (amount > 0),
  tax_amount       numeric(18,3) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  money_account_id uuid REFERENCES money_accounts(id),
  rep_id           uuid REFERENCES users(id),
  warehouse_id     uuid REFERENCES warehouses(id),
  payee            text,
  reference        text,
  notes            text,
  attachment_url   text,
  status           text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','void')),
  void_reason      text,
  voided_at        timestamptz,
  voided_by        uuid REFERENCES users(id),
  created_by       uuid REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number),
  CHECK ((money_account_id IS NULL) <> (rep_id IS NULL))
);
CREATE INDEX expenses_date ON expenses(tenant_id, expense_date);

CREATE OR REPLACE FUNCTION expenses_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'posted' OR NEW.status <> 'void' OR
     (to_jsonb(NEW) - ARRAY['status','void_reason','voided_at','voided_by'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','void_reason','voided_at','voided_by']) THEN
    RAISE EXCEPTION 'IMMUTABLE: expense % can only be voided once', OLD.number;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER expenses_guard BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION expenses_guard_update();
CREATE TRIGGER expenses_no_delete BEFORE DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- تحويل بين صندوق وبنك (إيداع نقدية، سحب، تحويل بين بنكين)
CREATE TABLE money_transfers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id),
  number          text NOT NULL,
  from_account_id uuid NOT NULL REFERENCES money_accounts(id),
  to_account_id   uuid NOT NULL REFERENCES money_accounts(id),
  amount          numeric(18,3) NOT NULL CHECK (amount > 0),
  reference       text,
  notes           text,
  transfer_date   timestamptz NOT NULL DEFAULT now(),
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number),
  CHECK (from_account_id <> to_account_id)
);
CREATE TRIGGER money_transfers_immutable BEFORE UPDATE OR DELETE ON money_transfers FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['money_accounts','cheques','expenses','money_transfers'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END $$;

-- الشركات الموجودة: حسابات المصاريف الجاهزة، الصندوق والبنك الافتراضيان، وتسجيل الشيكات السابقة في الدفتر
DO $$
DECLARE tid uuid;
BEGIN
  FOR tid IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.tenant_id', tid::text, true);

    INSERT INTO accounts(tenant_id, code, name, type) VALUES
      (tid, '5302', 'رواتب وأجور', 'expense'),
      (tid, '5303', 'وقود ومحروقات', 'expense'),
      (tid, '5304', 'صيانة السيارات', 'expense'),
      (tid, '5305', 'إيجارات', 'expense'),
      (tid, '5306', 'كهرباء ومياه واتصالات', 'expense'),
      (tid, '5307', 'رسوم ورخص حكومية', 'expense'),
      (tid, '5308', 'عمولات ومصاريف بنكية', 'expense'),
      (tid, '5309', 'ضيافة ونثريات', 'expense')
    ON CONFLICT DO NOTHING;

    INSERT INTO money_accounts(tenant_id, kind, name, account_id)
    SELECT tid, 'cash', 'الصندوق الرئيسي', id FROM accounts WHERE system_key = 'CASH_MAIN'
    ON CONFLICT DO NOTHING;
    INSERT INTO money_accounts(tenant_id, kind, name, account_id)
    SELECT tid, 'bank', 'البنك', id FROM accounts WHERE system_key = 'BANK'
    ON CONFLICT DO NOTHING;

    INSERT INTO cheques(tenant_id, direction, source_type, source_id, source_number, cheque_no, bank_name, due_date, amount, customer_id, created_at)
    SELECT tid, 'in', 'payment', p.id, p.number, p.cheque_no, p.bank_name, p.cheque_due_date, p.amount, p.customer_id, p.received_at
      FROM payments p WHERE p.method = 'cheque'
    ON CONFLICT DO NOTHING;
    INSERT INTO cheques(tenant_id, direction, source_type, source_id, source_number, cheque_no, bank_name, due_date, amount, supplier_id, created_at)
    SELECT tid, 'out', 'supplier_payment', p.id, p.number, p.cheque_no, p.bank_name, p.cheque_due_date, p.amount, p.supplier_id, p.paid_at
      FROM supplier_payments p WHERE p.method = 'cheque'
    ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END $$;

-- المورد المدفوع له بحوالة/نقد: من أي صندوق أو بنك
ALTER TABLE supplier_payments ADD COLUMN money_account_id uuid REFERENCES money_accounts(id);
ALTER TABLE payments ADD COLUMN money_account_id uuid REFERENCES money_accounts(id);
