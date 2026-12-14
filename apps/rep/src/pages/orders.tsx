import { Card, EmptyState, Money, Num } from '@/components/ui';
import { fmtDate, fmtQty } from '@/lib/format';
import { OrderStatus } from '../components/status';
import { useStore } from '../lib/store';

/** مندوب الذمم: طلبياته اللي لسا ما تنفّذت (بانتظار الإرسال، بانتظار موافقة المدير، بانتظار التجهيز) */
export function OrdersPage() {
  const { view, bundle } = useStore();
  if (!view || !bundle) return null;
  const orders = view.openOrders;
  const pending = orders.filter((o) => o.status === 'pending_approval');
  const total = orders.reduce((s, o) => s + Number(o.estTotal), 0);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">طلبياتي</h1>
        <div className="text-sm text-muted">الطلبيات اللي لسا ما انعملت فاتورتها. لما المستودع يجهّزها بتطلع بفواتيرك.</div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="card p-4">
          <div className="text-xs text-muted">قيد التنفيذ</div>
          <div className="mt-1 text-lg font-bold"><Num>{orders.length}</Num> طلبية</div>
          <div className="text-xs text-muted"><Money v={total.toFixed(3)} cur /> تقديري</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-muted">بانتظار موافقة المدير</div>
          <div className={`mt-1 text-lg font-bold ${pending.length ? 'text-accent' : ''}`}><Num>{pending.length}</Num></div>
          <div className="text-xs text-muted">تجاوزت سقف دين العميل</div>
        </div>
      </div>
      {orders.length === 0 ? (
        <Card><EmptyState title="ما في طلبيات قيد التنفيذ" hint="افتح عميل من «عملائي» واعمل طلبية جديدة" icon="invoice" /></Card>
      ) : (
        <ul className="space-y-2.5">
          {orders.map((o) => {
            const c = view.byCustomer.get(o.customerId);
            return (
              <li key={o.key} className="card">
                <a href={`#/c/${o.customerId}`} className="block p-3.5 active:bg-surface-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{c?.name ?? '—'}</div>
                      <div className="text-xs text-muted">طلبية <span className="num">{o.number}</span> · تسليم <Num>{fmtDate(o.deliveryDate)}</Num></div>
                    </div>
                    <div className="flex flex-col items-end gap-1"><Money v={o.estTotal} strong /><OrderStatus o={o} /></div>
                  </div>
                  <div className="mt-1.5 text-xs text-muted">
                    {o.lines.map((l) => `${view.byProduct.get(l.productId)?.name ?? ''} ${fmtQty(l.qty)}`).join('، ')}
                  </div>
                  {o.approvalReason && <div className="mt-2 rounded-lg bg-accent-soft p-2 text-xs">{o.approvalReason}</div>}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
