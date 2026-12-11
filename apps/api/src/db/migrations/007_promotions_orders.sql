-- المرحلة 5: العروض (خصم وبونص) والطلبيات المسبقة

-- ===== العروض =====
CREATE TABLE promotions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id),
  name             text NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('discount', 'bonus')),
  -- النطاق: صنف محدد، أو فئة، أو (الاثنين فارغين) كل الأصناف
  product_id       uuid REFERENCES products(id),
  category         text,
  min_qty          numeric(18,3) NOT NULL DEFAULT 0 CHECK (min_qty >= 0),     -- بالوحدة الأساسية، على السطر الواحد
  discount_pct     numeric(5,2) CHECK (discount_pct > 0 AND discount_pct <= 100),
  bonus_product_id uuid REFERENCES products(id),
  bonus_qty        numeric(18,3) CHECK (bonus_qty > 0),                      -- بالوحدة الأساسية لكل min_qty
  starts_on        date NOT NULL,
  ends_on          date NOT NULL,
  is_active        boolean NOT NULL DEFAULT true,
  notes            text,
  created_by       uuid REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on),
  CHECK (product_id IS NULL OR category IS NULL),
  CHECK (kind <> 'discount' OR discount_pct IS NOT NULL),
  CHECK (kind <> 'bonus' OR (bonus_qty IS NOT NULL AND min_qty > 0))
);
CREATE INDEX promotions_active ON promotions(tenant_id, ends_on) WHERE is_active;

ALTER TABLE invoice_lines ADD COLUMN promotion_id uuid REFERENCES promotions(id);
ALTER TABLE invoice_lines ADD COLUMN promo_discount_pct numeric(5,2) NOT NULL DEFAULT 0;
ALTER TABLE invoice_lines ADD COLUMN is_bonus boolean NOT NULL DEFAULT false;

-- ===== الطلبيات المسبقة =====
CREATE TABLE sales_orders (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id),
  number         text NOT NULL,
  client_uuid    uuid NOT NULL,
  customer_id    uuid NOT NULL REFERENCES customers(id),
  rep_id         uuid NOT NULL REFERENCES users(id),
  delivery_date  date NOT NULL,
  status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'cancelled')),
  est_total      numeric(18,3) NOT NULL DEFAULT 0,
  notes          text,
  invoice_id     uuid REFERENCES invoices(id),
  cancel_reason  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  closed_at      timestamptz,
  closed_by      uuid REFERENCES users(id),
  UNIQUE (tenant_id, number),
  UNIQUE (tenant_id, client_uuid)
);
CREATE INDEX sales_orders_open ON sales_orders(tenant_id, rep_id, delivery_date) WHERE status = 'open';

CREATE TABLE sales_order_lines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  order_id    uuid NOT NULL REFERENCES sales_orders(id),
  line_no     integer NOT NULL,
  product_id  uuid NOT NULL REFERENCES products(id),
  unit_id     uuid NOT NULL REFERENCES product_units(id),
  qty         numeric(18,3) NOT NULL CHECK (qty > 0),
  base_qty    numeric(18,3) NOT NULL CHECK (base_qty > 0),
  est_price   numeric(18,3) NOT NULL DEFAULT 0,
  UNIQUE (order_id, line_no)
);

-- الطلبية مغلقة (منفذة/ملغاة) لا تعود مفتوحة، وأسطرها لا تتغير
CREATE FUNCTION sales_orders_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'لا يمكن حذف طلبية، ألغها بدلاً من ذلك'; END IF;
  IF OLD.status <> 'open' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'الطلبية مغلقة';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sales_orders_guard BEFORE UPDATE OR DELETE ON sales_orders FOR EACH ROW EXECUTE FUNCTION sales_orders_guard();

CREATE FUNCTION sales_order_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'أسطر الطلبية لا تُعدّل'; END $$;
CREATE TRIGGER sales_order_lines_guard BEFORE UPDATE OR DELETE ON sales_order_lines FOR EACH ROW EXECUTE FUNCTION sales_order_lines_guard();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['promotions', 'sales_orders', 'sales_order_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END $$;
