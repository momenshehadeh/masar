-- =====================================================================
-- مسار — المخطط الأساسي (المرحلة الأولى)
-- كل المبالغ NUMERIC(18,3): الدينار الأردني بثلاث خانات (فلس).
-- كل جدول يخص شركة فيه tenant_id ومحمي بـ Row-Level Security.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------- helper: current tenant from the request transaction ----------
CREATE OR REPLACE FUNCTION app_tenant_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

-- ---------------------------- tenants ----------------------------
CREATE TABLE tenants (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code               text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9-]{2,40}$'),
  name               text NOT NULL,
  tax_number         text,
  commercial_reg     text,
  address            text,
  phone              text,
  currency           text NOT NULL DEFAULT 'JOD',
  prices_include_tax boolean NOT NULL DEFAULT false,
  geofence_m         integer NOT NULL DEFAULT 150 CHECK (geofence_m > 0),
  enforce_geofence   boolean NOT NULL DEFAULT true,
  return_auto_approve_limit numeric(18,3) NOT NULL DEFAULT 0,
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------- users ----------------------------
CREATE TABLE users (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id),
  username         text NOT NULL,
  full_name        text NOT NULL,
  phone            text,
  password_hash    text NOT NULL,
  role             text NOT NULL CHECK (role IN ('owner','sales_manager','supervisor','accountant','storekeeper','rep')),
  max_discount_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (max_discount_pct BETWEEN 0 AND 100),
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, username)
);

-- ---------------------------- regions ----------------------------
CREATE TABLE regions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  name        text NOT NULL,
  governorate text NOT NULL,
  UNIQUE (tenant_id, name)
);

-- ---------------------------- tax ----------------------------
CREATE TABLE tax_categories (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code      text NOT NULL,
  name      text NOT NULL,
  kind      text NOT NULL CHECK (kind IN ('standard','reduced','zero','exempt')),
  rate      numeric(6,3) NOT NULL CHECK (rate >= 0 AND rate <= 100),
  UNIQUE (tenant_id, code),
  CHECK (kind NOT IN ('zero','exempt') OR rate = 0)
);

-- ---------------------------- products ----------------------------
CREATE TABLE products (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id),
  sku             text NOT NULL,
  barcode         text,
  name            text NOT NULL,
  category        text,
  base_unit       text NOT NULL DEFAULT 'حبة',
  tax_category_id uuid NOT NULL REFERENCES tax_categories(id),
  track_batches   boolean NOT NULL DEFAULT false,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, sku)
);

CREATE TABLE product_units (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  product_id uuid NOT NULL REFERENCES products(id),
  name       text NOT NULL,
  factor     numeric(18,3) NOT NULL CHECK (factor > 0),   -- عدد الوحدات الأساسية في هذه الوحدة
  barcode    text,
  is_base    boolean NOT NULL DEFAULT false,
  UNIQUE (product_id, name)
);
CREATE UNIQUE INDEX product_units_one_base ON product_units(product_id) WHERE is_base;

CREATE TABLE price_lists (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  name       text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, name)
);
CREATE UNIQUE INDEX price_lists_one_default ON price_lists(tenant_id) WHERE is_default;

CREATE TABLE price_list_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  price_list_id uuid NOT NULL REFERENCES price_lists(id),
  product_id    uuid NOT NULL REFERENCES products(id),
  unit_id       uuid NOT NULL REFERENCES product_units(id),
  price         numeric(18,3) NOT NULL CHECK (price >= 0),
  UNIQUE (price_list_id, unit_id)
);

-- ---------------------------- warehouses ----------------------------
CREATE TABLE warehouses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  code          text NOT NULL,
  name          text NOT NULL,
  type          text NOT NULL CHECK (type IN ('main','branch','van','damaged')),
  vehicle_plate text,
  rep_id        uuid REFERENCES users(id),
  is_active     boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, code)
);
CREATE UNIQUE INDEX warehouses_one_van_per_rep ON warehouses(rep_id) WHERE rep_id IS NOT NULL AND type = 'van';

-- ---------------------------- customers ----------------------------
CREATE TABLE customers (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants(id),
  code               text NOT NULL,
  name               text NOT NULL,
  owner_name         text,
  phone              text,
  tax_number         text,
  category           text,
  region_id          uuid REFERENCES regions(id),
  address            text,
  lat                numeric(9,6),
  lng                numeric(9,6),
  price_list_id      uuid REFERENCES price_lists(id),
  credit_limit       numeric(18,3) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  payment_terms_days integer NOT NULL DEFAULT 0 CHECK (payment_terms_days >= 0),
  assigned_rep_id    uuid REFERENCES users(id),
  visit_days         smallint[] NOT NULL DEFAULT '{}',   -- 0=الأحد ... 6=السبت
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

-- ---------------------------- stock ----------------------------
CREATE TABLE batches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  product_id  uuid NOT NULL REFERENCES products(id),
  batch_no    text NOT NULL,
  expiry_date date,
  UNIQUE (product_id, batch_no)
);

CREATE TABLE stock_balances (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  product_id   uuid NOT NULL REFERENCES products(id),
  batch_id     uuid REFERENCES batches(id),
  qty          numeric(18,3) NOT NULL DEFAULT 0 CHECK (qty >= 0),
  UNIQUE NULLS NOT DISTINCT (warehouse_id, product_id, batch_id)
);

-- التكلفة بالمتوسط المرجّح على مستوى الشركة (لكل المستودعات المقيّمة؛ مستودع التوالف غير مقيّم)
CREATE TABLE product_costs (
  product_id  uuid PRIMARY KEY REFERENCES products(id),
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  avg_cost    numeric(18,6) NOT NULL DEFAULT 0 CHECK (avg_cost >= 0),
  valued_qty  numeric(18,3) NOT NULL DEFAULT 0 CHECK (valued_qty >= 0)
);

CREATE TABLE stock_movements (
  id           bigserial PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  product_id   uuid NOT NULL REFERENCES products(id),
  batch_id     uuid REFERENCES batches(id),
  qty          numeric(18,3) NOT NULL CHECK (qty <> 0),   -- موجب = دخول، سالب = خروج
  unit_cost    numeric(18,6) NOT NULL DEFAULT 0,
  doc_type     text NOT NULL,
  doc_id       uuid NOT NULL,
  created_by   uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_wh_date ON stock_movements(warehouse_id, created_at);
CREATE INDEX stock_movements_doc ON stock_movements(doc_type, doc_id);

CREATE TABLE stock_documents (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id),
  number            text NOT NULL,
  type              text NOT NULL CHECK (type IN ('receipt','load','unload','transfer','adjustment','damage_writeoff')),
  from_warehouse_id uuid REFERENCES warehouses(id),
  to_warehouse_id   uuid REFERENCES warehouses(id),
  supplier_name     text,
  reference         text,
  notes             text,
  total_cost        numeric(18,3) NOT NULL DEFAULT 0,
  input_tax         numeric(18,3) NOT NULL DEFAULT 0,
  doc_date          timestamptz NOT NULL DEFAULT now(),
  created_by        uuid REFERENCES users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);

CREATE TABLE stock_document_lines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  document_id uuid NOT NULL REFERENCES stock_documents(id),
  product_id  uuid NOT NULL REFERENCES products(id),
  unit_id     uuid NOT NULL REFERENCES product_units(id),
  qty         numeric(18,3) NOT NULL,
  base_qty    numeric(18,3) NOT NULL,
  unit_cost   numeric(18,6) NOT NULL DEFAULT 0,   -- لكل وحدة أساسية
  batch_id    uuid REFERENCES batches(id)
);

-- ---------------------------- visits ----------------------------
CREATE TABLE visits (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id),
  client_uuid    uuid,
  rep_id         uuid NOT NULL REFERENCES users(id),
  customer_id    uuid NOT NULL REFERENCES customers(id),
  outcome        text NOT NULL CHECK (outcome IN ('sale','no_sale','collection','return')),
  no_sale_reason text,
  lat            numeric(9,6),
  lng            numeric(9,6),
  distance_m     numeric(12,1),
  ref_id         uuid,
  visited_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, client_uuid)
);
CREATE INDEX visits_rep_date ON visits(rep_id, visited_at);

-- ---------------------------- invoices ----------------------------
CREATE TABLE invoices (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id),
  number              text NOT NULL,
  client_uuid         uuid NOT NULL,
  customer_id         uuid NOT NULL REFERENCES customers(id),
  customer_name       text NOT NULL,
  customer_tax_number text,
  rep_id              uuid NOT NULL REFERENCES users(id),
  warehouse_id        uuid NOT NULL REFERENCES warehouses(id),
  payment_type        text NOT NULL CHECK (payment_type IN ('cash','credit')),
  prices_include_tax  boolean NOT NULL,
  issued_at           timestamptz NOT NULL DEFAULT now(),
  due_date            date NOT NULL,
  gross_total         numeric(18,3) NOT NULL,
  discount_total      numeric(18,3) NOT NULL,
  net_total           numeric(18,3) NOT NULL,
  tax_total           numeric(18,3) NOT NULL,
  total               numeric(18,3) NOT NULL CHECK (total >= 0),
  cost_total          numeric(18,3) NOT NULL,
  lat                 numeric(9,6),
  lng                 numeric(9,6),
  distance_m          numeric(12,1),
  outside_geofence    boolean NOT NULL DEFAULT false,
  signature_data      text,
  stamp_photo_url     text,
  notes               text,
  einvoice_status     text NOT NULL DEFAULT 'pending' CHECK (einvoice_status IN ('pending','accepted','failed')),
  einvoice_uuid       text,
  einvoice_qr         text,
  einvoice_error      text,
  einvoice_attempts   integer NOT NULL DEFAULT 0,
  einvoice_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number),
  UNIQUE (tenant_id, client_uuid)
);
CREATE INDEX invoices_tenant_date ON invoices(tenant_id, issued_at);
CREATE INDEX invoices_customer ON invoices(customer_id);
CREATE INDEX invoices_rep ON invoices(rep_id, issued_at);

CREATE TABLE invoice_lines (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id),
  invoice_id        uuid NOT NULL REFERENCES invoices(id),
  line_no           integer NOT NULL,
  product_id        uuid NOT NULL REFERENCES products(id),
  product_name      text NOT NULL,
  unit_id           uuid NOT NULL REFERENCES product_units(id),
  unit_name         text NOT NULL,
  qty               numeric(18,3) NOT NULL CHECK (qty > 0),
  base_qty          numeric(18,3) NOT NULL CHECK (base_qty > 0),
  unit_price        numeric(18,3) NOT NULL,
  gross             numeric(18,3) NOT NULL,
  discount_pct      numeric(5,2) NOT NULL DEFAULT 0,
  discount_amount   numeric(18,3) NOT NULL DEFAULT 0,
  net               numeric(18,3) NOT NULL,
  tax_category_code text NOT NULL,
  tax_rate          numeric(6,3) NOT NULL,
  tax_amount        numeric(18,3) NOT NULL,
  total             numeric(18,3) NOT NULL,
  unit_cost         numeric(18,6) NOT NULL,
  cost_amount       numeric(18,3) NOT NULL,
  UNIQUE (invoice_id, line_no)
);
CREATE INDEX invoice_lines_product ON invoice_lines(product_id);

-- ---------------------------- returns & damages ----------------------------
CREATE TABLE returns (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id),
  number              text NOT NULL,
  client_uuid         uuid NOT NULL,
  kind                text NOT NULL CHECK (kind IN ('return','damage')),
  customer_id         uuid NOT NULL REFERENCES customers(id),
  customer_name       text NOT NULL,
  customer_tax_number text,
  rep_id              uuid NOT NULL REFERENCES users(id),
  warehouse_id        uuid NOT NULL REFERENCES warehouses(id),
  original_invoice_id uuid REFERENCES invoices(id),
  refund_method       text NOT NULL CHECK (refund_method IN ('credit','cash')),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reason              text,
  notes               text,
  prices_include_tax  boolean NOT NULL,
  net_total           numeric(18,3) NOT NULL,
  tax_total           numeric(18,3) NOT NULL,
  total               numeric(18,3) NOT NULL,
  cost_total          numeric(18,3) NOT NULL DEFAULT 0,
  credit_note_number  text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  decided_by          uuid REFERENCES users(id),
  decided_at          timestamptz,
  decision_note       text,
  einvoice_status     text CHECK (einvoice_status IN ('pending','accepted','failed')),
  einvoice_uuid       text,
  einvoice_qr         text,
  einvoice_error      text,
  einvoice_attempts   integer NOT NULL DEFAULT 0,
  einvoice_at         timestamptz,
  UNIQUE (tenant_id, number),
  UNIQUE (tenant_id, client_uuid),
  UNIQUE (tenant_id, credit_note_number)
);
CREATE INDEX returns_tenant_status ON returns(tenant_id, status);

CREATE TABLE return_lines (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  return_id    uuid NOT NULL REFERENCES returns(id),
  line_no      integer NOT NULL,
  product_id   uuid NOT NULL REFERENCES products(id),
  product_name text NOT NULL,
  unit_id      uuid NOT NULL REFERENCES product_units(id),
  unit_name    text NOT NULL,
  qty          numeric(18,3) NOT NULL CHECK (qty > 0),
  base_qty     numeric(18,3) NOT NULL CHECK (base_qty > 0),
  unit_price   numeric(18,3) NOT NULL,
  net          numeric(18,3) NOT NULL,
  tax_category_code text NOT NULL,
  tax_rate     numeric(6,3) NOT NULL,
  tax_amount   numeric(18,3) NOT NULL,
  total        numeric(18,3) NOT NULL,
  reason_code  text NOT NULL,
  photo_url    text,
  batch_id     uuid REFERENCES batches(id),
  unit_cost    numeric(18,6) NOT NULL DEFAULT 0,
  UNIQUE (return_id, line_no)
);

-- ---------------------------- payments ----------------------------
CREATE TABLE cash_settlements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id),
  number          text NOT NULL,
  rep_id          uuid NOT NULL REFERENCES users(id),
  expected_cash   numeric(18,3) NOT NULL,
  counted_cash    numeric(18,3) NOT NULL CHECK (counted_cash >= 0),
  difference      numeric(18,3) NOT NULL,
  notes           text,
  settled_by      uuid NOT NULL REFERENCES users(id),
  settled_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number),
  CHECK (difference = 0 OR notes IS NOT NULL AND length(trim(notes)) > 0)
);

CREATE TABLE payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id),
  number          text NOT NULL,
  client_uuid     uuid NOT NULL,
  customer_id     uuid NOT NULL REFERENCES customers(id),
  rep_id          uuid NOT NULL REFERENCES users(id),
  method          text NOT NULL CHECK (method IN ('cash','cheque','transfer')),
  amount          numeric(18,3) NOT NULL CHECK (amount > 0),
  cheque_no       text,
  cheque_due_date date,
  bank_name       text,
  notes           text,
  received_at     timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number),
  UNIQUE (tenant_id, client_uuid),
  CHECK (method <> 'cheque' OR (cheque_no IS NOT NULL AND cheque_due_date IS NOT NULL))
);

CREATE TABLE payment_allocations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  payment_id uuid NOT NULL REFERENCES payments(id),
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  amount     numeric(18,3) NOT NULL CHECK (amount > 0)
);
CREATE INDEX payment_allocations_invoice ON payment_allocations(invoice_id);

-- ---------------------------- accounting ----------------------------
CREATE TABLE accounts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  code       text NOT NULL,
  name       text NOT NULL,
  type       text NOT NULL CHECK (type IN ('asset','liability','equity','revenue','expense')),
  system_key text,
  is_active  boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, system_key)
);

CREATE TABLE journal_entries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  number      text NOT NULL,
  entry_date  timestamptz NOT NULL,
  description text NOT NULL,
  source_type text NOT NULL,
  source_id   uuid,
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);
CREATE INDEX journal_entries_date ON journal_entries(tenant_id, entry_date);
CREATE INDEX journal_entries_source ON journal_entries(source_type, source_id);

CREATE TABLE journal_lines (
  id           bigserial PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  entry_id     uuid NOT NULL REFERENCES journal_entries(id),
  account_id   uuid NOT NULL REFERENCES accounts(id),
  debit        numeric(18,3) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit       numeric(18,3) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  customer_id  uuid REFERENCES customers(id),
  rep_id       uuid REFERENCES users(id),
  warehouse_id uuid REFERENCES warehouses(id),
  memo         text,
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);
CREATE INDEX journal_lines_entry ON journal_lines(entry_id);
CREATE INDEX journal_lines_account ON journal_lines(account_id);
CREATE INDEX journal_lines_customer ON journal_lines(customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX journal_lines_rep ON journal_lines(rep_id) WHERE rep_id IS NOT NULL;

-- ---------------------------- numbering & audit ----------------------------
CREATE TABLE doc_sequences (
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  key        text NOT NULL,
  prefix     text NOT NULL,
  next_value bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE audit_logs (
  id         bigserial PRIMARY KEY,
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  user_id    uuid REFERENCES users(id),
  action     text NOT NULL,
  entity     text NOT NULL,
  entity_id  text,
  data       jsonb,
  ip         text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_tenant_date ON audit_logs(tenant_id, created_at);

-- =====================================================================
-- سلامة البيانات
-- =====================================================================

-- 1) كل قيد يجب أن يكون متوازناً (يُفحص عند نهاية المعاملة)
CREATE OR REPLACE FUNCTION check_entry_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE d numeric; c numeric; n int;
BEGIN
  SELECT coalesce(sum(debit),0), coalesce(sum(credit),0), count(*)
    INTO d, c, n FROM journal_lines WHERE entry_id = NEW.entry_id;
  IF n < 2 OR d <> c THEN
    RAISE EXCEPTION 'JOURNAL_UNBALANCED: entry % debit=% credit=% lines=%', NEW.entry_id, d, c, n;
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER journal_lines_balanced
  AFTER INSERT ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_entry_balanced();

-- 2) المستندات المالية غير قابلة للتعديل أو الحذف
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE: % cannot be %d', TG_TABLE_NAME, lower(TG_OP);
END $$;

CREATE TRIGGER invoice_lines_immutable BEFORE UPDATE OR DELETE ON invoice_lines FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER journal_lines_immutable BEFORE UPDATE OR DELETE ON journal_lines FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER stock_movements_immutable BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER payments_immutable BEFORE UPDATE OR DELETE ON payments FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER payment_allocations_immutable BEFORE UPDATE OR DELETE ON payment_allocations FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER cash_settlements_immutable BEFORE UPDATE OR DELETE ON cash_settlements FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER invoices_no_delete BEFORE DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER returns_no_delete BEFORE DELETE ON returns FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- الفاتورة: يُسمح فقط بتحديث حالة الفوترة الإلكترونية
CREATE OR REPLACE FUNCTION invoices_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['einvoice_status','einvoice_uuid','einvoice_qr','einvoice_error','einvoice_attempts','einvoice_at'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['einvoice_status','einvoice_uuid','einvoice_qr','einvoice_error','einvoice_attempts','einvoice_at']) THEN
    RAISE EXCEPTION 'IMMUTABLE: issued invoice % cannot be modified; use a credit note', OLD.number;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoices_guard BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION invoices_guard_update();

-- المرتجع: بعد اعتماده أو رفضه لا يتغير إلا حالة الفوترة الإلكترونية
CREATE OR REPLACE FUNCTION returns_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'pending' AND
     (to_jsonb(NEW) - ARRAY['einvoice_status','einvoice_uuid','einvoice_qr','einvoice_error','einvoice_attempts','einvoice_at'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['einvoice_status','einvoice_uuid','einvoice_qr','einvoice_error','einvoice_attempts','einvoice_at']) THEN
    RAISE EXCEPTION 'IMMUTABLE: decided return % cannot be modified', OLD.number;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER returns_guard BEFORE UPDATE ON returns FOR EACH ROW EXECUTE FUNCTION returns_guard_update();
CREATE TRIGGER return_lines_immutable BEFORE UPDATE OR DELETE ON return_lines FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- =====================================================================
-- عزل الشركات: Row-Level Security
-- =====================================================================
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users','regions','tax_categories','products','product_units','price_lists','price_list_items',
    'warehouses','customers','batches','stock_balances','product_costs','stock_movements',
    'stock_documents','stock_document_lines','visits','invoices','invoice_lines','returns','return_lines',
    'cash_settlements','payments','payment_allocations','accounts','journal_entries','journal_lines',
    'doc_sequences','audit_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END $$;

-- tenants: كل شركة ترى سجلها فقط (المالك owner يتجاوز لأنه لا يوجد FORCE)
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_self ON tenants USING (id = app_tenant_id()) WITH CHECK (id = app_tenant_id());

-- للدخول: تحويل رمز الشركة إلى المعرّف بدون كشف باقي الشركات
CREATE OR REPLACE FUNCTION resolve_tenant(p_code text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM tenants WHERE code = lower(p_code) AND is_active
$$;

-- للمهام الخلفية (مثل طابور الفوترة الإلكترونية)
CREATE OR REPLACE FUNCTION active_tenant_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM tenants WHERE is_active
$$;
