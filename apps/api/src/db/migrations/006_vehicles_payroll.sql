-- المرحلة 4: ملف السيارة (ترخيص، تأمين، عدّاد) والرواتب (موظفون، سلف، مسيّر رواتب شهري مع الضمان والعمولات)

-- ---------------------------- السيارات ----------------------------
ALTER TABLE warehouses
  ADD COLUMN vehicle_make     text,
  ADD COLUMN vehicle_model    text,
  ADD COLUMN vehicle_year     int CHECK (vehicle_year BETWEEN 1980 AND 2100),
  ADD COLUMN license_expiry   date,
  ADD COLUMN insurance_expiry date;

-- قراءة العدّاد عند تعبئة الوقود أو الصيانة: لحساب الكيلومترات وتكلفة الكيلو
ALTER TABLE expenses ADD COLUMN odometer int CHECK (odometer >= 0);

-- ---------------------------- الموظفون ----------------------------
CREATE TABLE employees (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id),
  code            text NOT NULL,
  full_name       text NOT NULL,
  user_id         uuid REFERENCES users(id),
  job_title       text,
  phone           text,
  national_id     text,
  hire_date       date,
  basic_salary    numeric(18,3) NOT NULL DEFAULT 0 CHECK (basic_salary >= 0),
  allowances      numeric(18,3) NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  ssc_enrolled    boolean NOT NULL DEFAULT true,
  ssc_number      text,
  commission_pct  numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_pct BETWEEN 0 AND 100),
  income_tax      numeric(18,3) NOT NULL DEFAULT 0 CHECK (income_tax >= 0),
  bank_name       text,
  iban            text,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);
CREATE UNIQUE INDEX employees_one_per_user ON employees(user_id) WHERE user_id IS NOT NULL;

-- سلفة لموظف: تُخصم من راتبه لاحقاً
CREATE TABLE employee_advances (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id),
  number           text NOT NULL,
  employee_id      uuid NOT NULL REFERENCES employees(id),
  amount           numeric(18,3) NOT NULL CHECK (amount > 0),
  money_account_id uuid NOT NULL REFERENCES money_accounts(id),
  given_at         timestamptz NOT NULL DEFAULT now(),
  notes            text,
  created_by       uuid REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);
CREATE TRIGGER employee_advances_immutable BEFORE UPDATE OR DELETE ON employee_advances FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- ---------------------------- مسيّر الرواتب ----------------------------
CREATE TABLE payrolls (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants(id),
  number             text NOT NULL,
  period             date NOT NULL CHECK (extract(day FROM period) = 1),
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted', 'paid')),
  ssc_employee_rate  numeric(5,2) NOT NULL,
  ssc_employer_rate  numeric(5,2) NOT NULL,
  notes              text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid REFERENCES users(id),
  posted_at          timestamptz,
  posted_by          uuid REFERENCES users(id),
  paid_at            timestamptz,
  paid_by            uuid REFERENCES users(id),
  money_account_id   uuid REFERENCES money_accounts(id),
  UNIQUE (tenant_id, number),
  UNIQUE (tenant_id, period)
);

CREATE TABLE payroll_lines (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants(id),
  payroll_id         uuid NOT NULL REFERENCES payrolls(id) ON DELETE CASCADE,
  employee_id        uuid NOT NULL REFERENCES employees(id),
  basic              numeric(18,3) NOT NULL DEFAULT 0,
  allowances         numeric(18,3) NOT NULL DEFAULT 0,
  sales_base         numeric(18,3) NOT NULL DEFAULT 0,
  commission         numeric(18,3) NOT NULL DEFAULT 0 CHECK (commission >= 0),
  additions          numeric(18,3) NOT NULL DEFAULT 0 CHECK (additions >= 0),
  deductions         numeric(18,3) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  advance_deduction  numeric(18,3) NOT NULL DEFAULT 0 CHECK (advance_deduction >= 0),
  ssc_base           numeric(18,3) NOT NULL DEFAULT 0,
  ssc_employee       numeric(18,3) NOT NULL DEFAULT 0,
  ssc_employer       numeric(18,3) NOT NULL DEFAULT 0,
  income_tax         numeric(18,3) NOT NULL DEFAULT 0 CHECK (income_tax >= 0),
  gross              numeric(18,3) NOT NULL DEFAULT 0,
  net                numeric(18,3) NOT NULL DEFAULT 0 CHECK (net >= 0),
  notes              text,
  UNIQUE (payroll_id, employee_id)
);

-- المسيّر يتعدّل ويُحذف وهو مسودة فقط؛ بعد الترحيل تتغير حالته للأمام فقط (مرحّل ← مدفوع)
CREATE FUNCTION payrolls_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'IMMUTABLE: payroll % is posted', OLD.number; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'paid' OR (OLD.status = 'posted' AND NEW.status <> 'paid')
     OR NEW.period <> OLD.period OR NEW.number <> OLD.number THEN
    RAISE EXCEPTION 'IMMUTABLE: payroll %', OLD.number;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER payrolls_guard BEFORE UPDATE OR DELETE ON payrolls FOR EACH ROW EXECUTE FUNCTION payrolls_guard();

CREATE FUNCTION payroll_lines_guard() RETURNS trigger AS $$
DECLARE st text;
BEGIN
  SELECT status INTO st FROM payrolls WHERE id = coalesce(NEW.payroll_id, OLD.payroll_id);
  -- حذف المسيّر المسودة يحذف أسطره (ON DELETE CASCADE): المسيّر نفسه غير موجود هنا
  IF st IS NOT NULL AND st <> 'draft' THEN RAISE EXCEPTION 'IMMUTABLE: payroll line of a posted payroll'; END IF;
  RETURN coalesce(NEW, OLD);
END $$ LANGUAGE plpgsql;
CREATE TRIGGER payroll_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_lines FOR EACH ROW EXECUTE FUNCTION payroll_lines_guard();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['employees','employee_advances','payrolls','payroll_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END $$;

-- حسابات الرواتب للشركات الموجودة (رواتب وأجور 5302 يصير حساباً نظامياً يرحّل عليه المسيّر)
DO $$
DECLARE tid uuid;
BEGIN
  FOR tid IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.tenant_id', tid::text, true);
    UPDATE accounts SET system_key = 'SALARIES' WHERE tenant_id = tid AND code = '5302' AND system_key IS NULL
      AND NOT EXISTS (SELECT 1 FROM accounts WHERE tenant_id = tid AND system_key = 'SALARIES');
    INSERT INTO accounts(tenant_id, code, name, type, system_key)
    SELECT tid, v.code, v.name, v.type, v.key
      FROM (VALUES
        ('5302', 'رواتب وأجور', 'expense', 'SALARIES'),
        ('5310', 'مساهمة الضمان الاجتماعي (حصة الشركة)', 'expense', 'SSC_EXPENSE'),
        ('5311', 'عمولات المندوبين', 'expense', 'COMMISSIONS'),
        ('2103', 'رواتب مستحقة الدفع', 'liability', 'SALARIES_PAYABLE'),
        ('2104', 'الضمان الاجتماعي المستحق', 'liability', 'SSC_PAYABLE'),
        ('2105', 'ضريبة دخل الموظفين المستحقة', 'liability', 'INCOME_TAX_PAYABLE'),
        ('1402', 'سلف الموظفين', 'asset', 'EMPLOYEE_ADVANCES')
      ) AS v(code, name, type, key)
     WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.tenant_id = tid AND a.system_key = v.key)
       AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.tenant_id = tid AND a.code = v.code);
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END $$;
