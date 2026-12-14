-- =====================================================================
-- مندوب الذمم: نوعان من المندوبين.
--   van    : كاش فان، يبيع من سيارته (كما كان).
--   credit : مندوب ذمم، بلا سيارة؛ يأخذ طلبيات آجلة تُجهّز من المستودع وتُفوتر عند التنفيذ، ويحصّل.
-- طلبية مندوب الذمم التي تتجاوز سقف دين العميل تنتظر موافقة المدير (pending_approval).
-- =====================================================================

ALTER TABLE users ADD COLUMN rep_type text NOT NULL DEFAULT 'van' CHECK (rep_type IN ('van', 'credit'));

ALTER TABLE sales_orders DROP CONSTRAINT sales_orders_status_check;
ALTER TABLE sales_orders ADD CONSTRAINT sales_orders_status_check CHECK (status IN ('pending_approval', 'open', 'fulfilled', 'cancelled'));
ALTER TABLE sales_orders
  ADD COLUMN fulfill_from    text NOT NULL DEFAULT 'van' CHECK (fulfill_from IN ('van', 'warehouse')),
  ADD COLUMN approval_reason text,
  ADD COLUMN approved_by     uuid REFERENCES users(id),
  ADD COLUMN approved_at     timestamptz;
CREATE INDEX sales_orders_pending ON sales_orders(tenant_id, created_at) WHERE status = 'pending_approval';

-- المغلقة (منفذة/ملغاة) لا تعود؛ بانتظار الموافقة ← مفتوحة أو ملغاة فقط
CREATE OR REPLACE FUNCTION sales_orders_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'لا يمكن حذف طلبية، ألغها بدلاً من ذلك'; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('fulfilled', 'cancelled') THEN RAISE EXCEPTION 'الطلبية مغلقة'; END IF;
    IF OLD.status = 'open' AND NEW.status = 'pending_approval' THEN RAISE EXCEPTION 'الطلبية معتمدة'; END IF;
    IF OLD.status = 'pending_approval' AND NEW.status = 'fulfilled' THEN RAISE EXCEPTION 'الطلبية بانتظار موافقة المدير'; END IF;
  END IF;
  RETURN NEW;
END $$;
