import type { Promo } from '@/lib/promotions';

export interface Session {
  server: string;             // https://masar.example.com
  token: string;
  user: { id: string; username: string; full_name: string; tenant_code: string; tenant_name: string; van_name: string | null; role: string };
  userKey: string;            // tenant/user — مستندات كل مستخدم منفصلة على نفس الجهاز
  needsLogin?: boolean;       // انتهت الجلسة: المستندات محفوظة وتنتظر تسجيل الدخول للمزامنة
}

export interface Unit { unitId: string; name: string; factor: string; isBase: boolean; barcode: string | null }
export interface Product { id: string; sku: string; barcode: string | null; sap_code?: string | null; name: string; category: string | null; base_unit: string; tax_rate: string; van_qty: string; units: Unit[] | null }
export interface Customer {
  id: string; code: string; name: string; owner_name: string | null; phone: string | null; tax_number: string | null; address: string | null;
  lat: string | null; lng: string | null; price_list_id: string | null; credit_limit: string; payment_terms_days: number; visit_days: number[];
  region_name: string | null; balance: string; visits_today: string[] | null;
}
export interface Bundle {
  serverTime: string;
  fetchedAt: string;          // وقت التحميل على الجهاز
  me: { id: string; username: string; full_name: string; max_discount_pct: string; rep_type?: 'van' | 'credit' };
  company: { code: string; name: string; tax_number: string | null; commercial_reg: string | null; address: string | null; phone: string | null;
    prices_include_tax: boolean; geofence_m: number; enforce_geofence: boolean; return_auto_approve_limit: string };
  van: { id: string; name: string; vehicle_plate: string | null } | null;
  customers: Customer[];
  products: Product[];
  priceLists: { default: string | null; items: Array<{ listId: string; productId: string; unitId: string; price: string }> };
  returnReasons: Record<'return' | 'damage', string[]>;
  recent: {
    invoices: Array<{ id: string; number: string; client_uuid: string; issued_at: string; customer_id: string; customer_name: string; payment_type: string; total: string; paid: string }>;
    payments: Array<{ id: string; number: string; client_uuid: string; received_at: string; customer_id: string; method: string; amount: string }>;
    returns: Array<{ id: string; number: string; client_uuid: string; created_at: string; customer_id: string; kind: string; status: string; total: string; refund_method: string }>;
  };
  cashOnHand: string;
  today: { invoices: number; total: string };
  promotions?: Promo[];
  orders?: ServerOrder[];
}

export interface ServerOrder {
  id: string; number: string; client_uuid: string; customer_id: string; delivery_date: string; est_total: string; notes: string | null; created_at: string;
  status?: 'open' | 'pending_approval'; fulfill_from?: 'van' | 'warehouse'; approval_reason?: string | null;
  lines: Array<{ productId: string; unitId: string; qty: string }>;
}

export type DocType = 'invoice' | 'payment' | 'return' | 'visit' | 'order';
export type DocStatus = 'pending' | 'synced' | 'rejected';

export interface DocLine { productId: string; name: string; unitId: string; unitName: string; qty: string; baseQty: string; price: string; discountPct: string; total: string; reasonCode?: string; isBonus?: boolean; promoPct?: string; promoName?: string }

/** مستند أُنشئ على الجهاز. payload هو ما يُرسل للخادم كما هو (مع clientUuid = localId) */
export interface LocalDoc {
  localId: string;
  userKey: string;
  type: DocType;
  ref: string;                // رقم مؤقت على الجهاز حتى يصدر الرقم الرسمي
  createdAt: string;
  status: DocStatus;
  error?: string;
  attempts?: number;
  syncedAt?: string;
  server?: { id: string; number: string; status?: string; total?: string };
  customerId: string;
  customerName: string;
  payload: Record<string, any>;
  photos?: Record<number, Blob>;   // صور التوالف بانتظار الرفع (رقم السطر ← الصورة)
  view: {
    total?: string; paymentType?: 'cash' | 'credit'; method?: string; amount?: string; kind?: 'return' | 'damage'; reason?: string;
    lines?: DocLine[]; deliveryDate?: string; orderRef?: string; gross?: string; discount?: string; net?: string; tax?: string; signature?: string | null; distanceM?: number | null; refundMethod?: string;
  };
}

/** مندوب الذمم: بلا سيارة، يأخذ طلبيات آجلة تُجهّز من المستودع، ويحصّل */
export const isCreditRep = (b: Bundle | null | undefined) => b?.me.rep_type === 'credit';
