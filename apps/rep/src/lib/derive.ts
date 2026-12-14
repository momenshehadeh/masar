import { milliToStr, toMilli } from '@/lib/money';
import { todayISO } from '@/lib/format';
import type { Bundle, Customer, LocalDoc, Product } from './types';

/** طلبية مفتوحة: من الخادم أو مسجّلة على الجهاز ولم تُنفّذ بفاتورة بعد */
export interface OpenOrder {
  key: string; serverId: string | null; localId: string | null; number: string; customerId: string; deliveryDate: string;
  lines: Array<{ productId: string; unitId: string; qty: string }>;
  /** sending = على الجهاز لم تصل بعد؛ pending_approval = تنتظر موافقة المدير (تجاوز سقف الدين) */
  status: 'sending' | 'open' | 'pending_approval';
  estTotal: string;
  approvalReason: string | null;
}

export interface View {
  openOrders: OpenOrder[];
  customers: Customer[];
  byCustomer: Map<string, Customer>;
  products: Product[];
  byProduct: Map<string, Product>;
  cashOnHand: string;
  today: { invoices: number; total: string };
}

/** هل ما زال أثر المستند غير ظاهر في بيانات الخادم المحمّلة؟ */
export function counts(d: LocalDoc, b: Bundle): boolean {
  if (d.status === 'pending') return true;
  return d.status === 'synced' && !!d.syncedAt && d.syncedAt > b.fetchedAt;
}

const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * الحالة الحالية = آخر بيانات من الخادم + أثر المستندات التي لم تصله بعد:
 * الفاتورة تُنقص مخزون السيارة وتزيد النقد أو رصيد العميل، والتحصيل يُنقص رصيد العميل.
 * المرتجعات لا أثر لها قبل اعتماد المشرف، فلا تُحتسب هنا.
 */
export function derive(b: Bundle, docs: LocalDoc[]): View {
  const customers = b.customers.map((c) => ({ ...c, visits_today: [...(c.visits_today ?? [])] }));
  const byCustomer = new Map(customers.map((c) => [c.id, c]));
  const products = b.products.map((p) => ({ ...p }));
  const byProduct = new Map(products.map((p) => [p.id, p]));
  let cash = toMilli(b.cashOnHand);
  let todayCount = b.today.invoices;
  let todayTotal = toMilli(b.today.total);
  const today = todayISO();

  for (const d of docs) {
    if (!counts(d, b)) continue;
    const c = byCustomer.get(d.customerId);
    const isToday = localDay(d.createdAt) === today;
    if (d.type === 'invoice') {
      const total = toMilli(d.view.total);
      for (const l of d.view.lines ?? []) {
        const p = byProduct.get(l.productId);
        if (p) p.van_qty = milliToStr(toMilli(p.van_qty) - toMilli(l.baseQty));
      }
      if (d.view.paymentType === 'cash') cash += total;
      else if (c) c.balance = milliToStr(toMilli(c.balance) + total);
      if (isToday) { todayCount += 1; todayTotal += total; c?.visits_today?.push('sale'); }
    } else if (d.type === 'payment') {
      const amt = toMilli(d.view.amount);
      if (c) c.balance = milliToStr(toMilli(c.balance) - amt);
      if (d.view.method === 'cash') cash += amt;
      if (isToday) c?.visits_today?.push('collection');
    } else if (d.type === 'return') {
      if (isToday) c?.visits_today?.push('return');
    } else if (d.type === 'visit') {
      if (isToday) c?.visits_today?.push('no_sale');
    }
  }
  // الطلبيات المفتوحة ناقص اللي تنفذت بفاتورة على الجهاز
  const usedServer = new Set<string>(); const usedLocal = new Set<string>();
  for (const d of docs) {
    if (d.type !== 'invoice' || d.status === 'rejected') continue;
    if (d.payload.orderId) usedServer.add(d.payload.orderId);
    if (d.payload.orderLocalId) usedLocal.add(d.payload.orderLocalId);
  }
  const serverUuids = new Set((b.orders ?? []).map((o) => o.client_uuid));
  const openOrders: OpenOrder[] = [];
  for (const d of docs) {
    if (d.type !== 'order' || d.status === 'rejected' || usedLocal.has(d.localId) || (d.server?.id && usedServer.has(d.server.id))) continue;
    if (d.status === 'synced' && !counts(d, b) && !serverUuids.has(d.localId)) continue; // تنفذت أو ألغيت على الخادم
    if (serverUuids.has(d.localId)) continue; // موجودة بقائمة الخادم
    openOrders.push({ key: d.localId, serverId: d.server?.id ?? null, localId: d.localId, number: d.server?.number || d.ref, customerId: d.customerId,
      deliveryDate: d.view.deliveryDate ?? '', lines: d.payload.lines, estTotal: d.view.total ?? '0',
      status: d.status === 'pending' ? 'sending' : d.server?.status === 'pending_approval' ? 'pending_approval' : 'open', approvalReason: null });
  }
  for (const o of b.orders ?? []) {
    if (usedServer.has(o.id) || usedLocal.has(o.client_uuid)) continue;
    openOrders.push({ key: o.id, serverId: o.id, localId: null, number: o.number, customerId: o.customer_id, deliveryDate: o.delivery_date, lines: o.lines,
      estTotal: o.est_total, status: o.status === 'pending_approval' ? 'pending_approval' : 'open', approvalReason: o.approval_reason ?? null });
  }
  openOrders.sort((x, y) => x.deliveryDate.localeCompare(y.deliveryDate));
  return { openOrders, customers, byCustomer, products, byProduct, cashOnHand: milliToStr(cash), today: { invoices: todayCount, total: milliToStr(todayTotal) } };
}
