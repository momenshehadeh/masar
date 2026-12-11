-- الفاتورة اليدوية (المحاسب)، إلغاء الفاتورة وتعديلها بإشعار دائن، وإعدادات الربط مع نظام الفوترة الوطني (جوفوترة)

ALTER TABLE invoices
  ADD COLUMN source                 text NOT NULL DEFAULT 'rep' CHECK (source IN ('rep', 'manual')),
  ADD COLUMN created_by             uuid REFERENCES users(id),
  ADD COLUMN replaces_invoice_id    uuid REFERENCES invoices(id),
  ADD COLUMN replaced_by_invoice_id uuid REFERENCES invoices(id),
  ADD COLUMN cancelled_at           timestamptz,
  ADD COLUMN cancelled_by           uuid REFERENCES users(id),
  ADD COLUMN cancel_reason          text,
  ADD COLUMN cancel_return_id       uuid REFERENCES returns(id),
  ADD COLUMN einvoice_icv           integer;

-- 'skipped': فاتورة أُلغيت قبل إرسالها للفوترة الوطنية فلا تُرسل
ALTER TABLE invoices DROP CONSTRAINT invoices_einvoice_status_check;
ALTER TABLE invoices ADD CONSTRAINT invoices_einvoice_status_check CHECK (einvoice_status IN ('pending', 'accepted', 'failed', 'skipped'));

ALTER TABLE returns
  ADD COLUMN is_cancellation boolean NOT NULL DEFAULT false,
  ADD COLUMN einvoice_icv    integer;
ALTER TABLE returns DROP CONSTRAINT returns_einvoice_status_check;
ALTER TABLE returns ADD CONSTRAINT returns_einvoice_status_check CHECK (einvoice_status IN ('pending', 'accepted', 'failed', 'skipped'));

-- الفاتورة: لا يتغير محتواها أبداً. يُسمح فقط بحالة الفوترة الإلكترونية، وبتسجيل الإلغاء مرة واحدة
CREATE OR REPLACE FUNCTION invoices_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ei text[] := ARRAY['einvoice_status','einvoice_uuid','einvoice_qr','einvoice_error','einvoice_attempts','einvoice_at','einvoice_icv'];
  cx text[] := ARRAY['cancelled_at','cancelled_by','cancel_reason','cancel_return_id','replaced_by_invoice_id'];
BEGIN
  IF (to_jsonb(NEW) - ei - cx) IS DISTINCT FROM (to_jsonb(OLD) - ei - cx) THEN
    RAISE EXCEPTION 'IMMUTABLE: issued invoice % cannot be modified; use a credit note', OLD.number;
  END IF;
  IF OLD.cancelled_at IS NOT NULL AND
     (to_jsonb(NEW) - ei - 'replaced_by_invoice_id') IS DISTINCT FROM (to_jsonb(OLD) - ei - 'replaced_by_invoice_id') THEN
    RAISE EXCEPTION 'IMMUTABLE: invoice % is already cancelled', OLD.number;
  END IF;
  IF OLD.replaced_by_invoice_id IS NOT NULL AND NEW.replaced_by_invoice_id IS DISTINCT FROM OLD.replaced_by_invoice_id THEN
    RAISE EXCEPTION 'IMMUTABLE: invoice % is already replaced', OLD.number;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION returns_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ei text[] := ARRAY['einvoice_status','einvoice_uuid','einvoice_qr','einvoice_error','einvoice_attempts','einvoice_at','einvoice_icv'];
BEGIN
  IF OLD.status <> 'pending' AND (to_jsonb(NEW) - ei) IS DISTINCT FROM (to_jsonb(OLD) - ei) THEN
    RAISE EXCEPTION 'IMMUTABLE: decided return % cannot be modified', OLD.number;
  END IF;
  RETURN NEW;
END $$;

-- إعدادات الربط مع نظام الفوترة الوطني لكل شركة.
-- المفتاح السري مشفّر (AES-256-GCM) بمفتاح مشتق من JWT_SECRET، ولا يُعاد أبداً عبر الواجهة.
CREATE TABLE einvoice_settings (
  tenant_id       uuid PRIMARY KEY REFERENCES tenants(id),
  provider        text NOT NULL DEFAULT 'mock' CHECK (provider IN ('mock', 'jofotara', 'off')),
  client_id       text,
  secret_key_enc  text,
  income_source   text,              -- تسلسل مصدر الدخل
  invoice_family  text NOT NULL DEFAULT 'general' CHECK (invoice_family IN ('general', 'income', 'special')),
  city_code       text NOT NULL DEFAULT 'JO-AM',
  next_icv        integer NOT NULL DEFAULT 1 CHECK (next_icv >= 1),
  updated_by      uuid REFERENCES users(id),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE einvoice_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE einvoice_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON einvoice_settings USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
