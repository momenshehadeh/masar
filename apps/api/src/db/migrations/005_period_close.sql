-- الإقفال الشهري: شهر مقفل لا يقبل أي قيد بتاريخ داخله
-- الإقفال بالترتيب (شهر بعد شهر)، وإعادة الفتح لآخر شهر مقفل فقط وبسبب مكتوب

CREATE TABLE period_closes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id),
  period         date NOT NULL CHECK (extract(day FROM period) = 1),
  status         text NOT NULL DEFAULT 'closed' CHECK (status IN ('closed', 'reopened')),
  summary        jsonb,
  notes          text,
  closed_at      timestamptz NOT NULL DEFAULT now(),
  closed_by      uuid REFERENCES users(id),
  reopened_at    timestamptz,
  reopened_by    uuid REFERENCES users(id),
  reopen_reason  text
);
-- إقفال واحد فعّال لكل شهر (المُعاد فتحه يبقى في السجل)
CREATE UNIQUE INDEX period_closes_one_active ON period_closes(tenant_id, period) WHERE status = 'closed';
CREATE INDEX period_closes_tenant ON period_closes(tenant_id, period);

-- السجل لا يُحذف، والتعديل الوحيد المسموح: إعادة الفتح
CREATE FUNCTION period_closes_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'IMMUTABLE period_closes'; END IF;
  IF OLD.status <> 'closed' OR NEW.status <> 'reopened'
     OR NEW.period <> OLD.period OR NEW.tenant_id <> OLD.tenant_id OR NEW.closed_at <> OLD.closed_at THEN
    RAISE EXCEPTION 'IMMUTABLE period_closes';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER period_closes_guard BEFORE UPDATE OR DELETE ON period_closes FOR EACH ROW EXECUTE FUNCTION period_closes_guard();

-- آخر يوم مقفل للشركة (NULL = لا يوجد إقفال)
CREATE FUNCTION books_locked_until(t uuid) RETURNS date AS $$
  SELECT max((period + interval '1 month' - interval '1 day')::date) FROM period_closes WHERE tenant_id = t AND status = 'closed'
$$ LANGUAGE sql STABLE;

-- الحماية النهائية في قاعدة البيانات: لا قيد بتاريخ داخل فترة مقفلة مهما كان مصدره
CREATE FUNCTION journal_period_open() RETURNS trigger AS $$
DECLARE lock date;
BEGIN
  lock := books_locked_until(NEW.tenant_id);
  IF lock IS NOT NULL AND (NEW.entry_date AT TIME ZONE 'Asia/Amman')::date <= lock THEN
    RAISE EXCEPTION 'PERIOD_CLOSED %', lock;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER journal_period_open BEFORE INSERT ON journal_entries FOR EACH ROW EXECUTE FUNCTION journal_period_open();

ALTER TABLE period_closes ENABLE ROW LEVEL SECURITY;
ALTER TABLE period_closes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON period_closes USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
