'use client';
import Link from 'next/link';
import { TrendChart } from '@/components/charts';
import { Icon } from '@/components/icons';
import { Card, EmptyState, ErrorBox, LinkButton, Loading, Money, PageHeader, Qty, StatCard, TableWrap } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDayShort, fmtInt, fmtPct, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { can } from '@/lib/roles';

interface ProductRow { id: string; sku: string; name: string; base_unit: string; qty_sold: string; profit: string; margin_pct: string; net_revenue: string }

function ProductTable({ title, rows, metric }: { title: string; rows: ProductRow[]; metric: 'profit' | 'qty' }) {
  return (
    <Card title={title} subtitle="منذ بداية الشهر" bodyClass="">
      {rows.length === 0 ? <EmptyState title="لا توجد مبيعات بعد" icon="chart" /> : (
        <table className="tbl">
          <thead><tr><th>الصنف</th><th className="n">{metric === 'qty' ? 'الكمية' : 'الربح'}</th><th className="n">الهامش</th></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td><div className="max-w-[14rem] truncate font-medium">{p.name}</div><div className="text-xs text-muted num">{p.sku}</div></td>
                <td className="n">{metric === 'qty' ? <Qty v={p.qty_sold} unit={p.base_unit} /> : <Money v={p.profit} signed />}</td>
                <td className="n text-muted"><span className="num">{fmtPct(p.margin_pct)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function Welcome() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title={`أهلاً ${user?.full_name ?? ''}`} subtitle="اختصارات عملك اليومي" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[
          { href: '/stock', label: 'أرصدة المخزون', icon: 'box' },
          { href: '/stock/receipt', label: 'استلام بضاعة', icon: 'plus' },
          { href: '/stock/transfer?type=load', label: 'تحميل سيارة', icon: 'truck' },
          { href: '/stock/transfer?type=unload', label: 'تفريغ سيارة', icon: 'truck' },
          { href: '/stock/expiring', label: 'قريبة الانتهاء', icon: 'clock' },
          { href: '/products', label: 'الأصناف', icon: 'tag' },
        ].map((l) => (
          <Link key={l.href} href={l.href} className="card flex items-center gap-3 p-4 hover:border-line-strong">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-soft text-brand-fg"><Icon name={l.icon} /></span>
            <span className="font-medium">{l.label}</span>
          </Link>
        ))}
      </div>
    </>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const allowed = can(user?.role, 'reports');
  const { data: d, error, loading, reload } = useApi<any>(allowed ? '/reports/dashboard' : null);
  if (!allowed) return <Welcome />;

  return (
    <>
      <PageHeader title="لوحة التحكم" subtitle={`اليوم ${fmtDate(todayISO())}`}
        actions={<LinkButton href="/returns" icon="return" size="sm">المرتجعات المعلقة</LinkButton>} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !d && <Loading rows={8} />}
      {d && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard icon="invoice" label="مبيعات اليوم (شامل الضريبة)" value={<Money v={d.today.total} cur />} sub={<>الصافي <Money v={d.today.net} /> · نقدي <Money v={d.today.cash_sales} /></>} />
            <StatCard icon="chart" tone="ok" label="مجمل ربح اليوم" value={<Money v={d.today.gross_profit} cur signed />} sub={<><span className="num">{fmtInt(d.today.invoices)}</span> فاتورة · <span className="num">{fmtInt(d.today.customers)}</span> عميل</>} />
            <StatCard icon="cash" tone="accent" label="تحصيلات اليوم" value={<Money v={d.today.collections} cur />} sub={<>نقدية لدى المندوبين <Money v={d.cashWithReps} /></>} href="/payments" />
            <StatCard icon="return" tone="warn" label="مرتجعات معلقة" value={<><span className="num">{fmtInt(d.pendingReturns.count)}</span> <span className="text-sm font-normal text-muted">مستند</span></>}
              sub={<>بقيمة <Money v={d.pendingReturns.total} cur /></>} href="/returns" />
            <StatCard icon="return" tone="neutral" label="مرتجعات اليوم المعتمدة" value={<Money v={d.today.returns} cur />} sub={<>توالف <Money v={d.today.damages} cur /></>} />
            <StatCard icon="chart" tone="brand" label="صافي مبيعات الشهر" value={<Money v={d.month.net_sales} cur />} sub={<>صافي الربح <Money v={d.month.profit} signed /></>} />
            <StatCard icon="users" tone="info" label="الذمم القائمة" value={<Money v={d.arOutstanding} cur />} href="/reports/ar-aging" sub="أعمار الذمم ←" />
            <StatCard icon="scale" tone="accent" label="نقدية لدى المندوبين" value={<Money v={d.cashWithReps} cur />} href="/settlements" sub="بانتظار التسوية" />
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Card title="المبيعات والربح — آخر 30 يوماً" subtitle="صافي المبيعات قبل الضريبة ومجمل الربح، بالدينار" className="xl:col-span-2">
              <TrendChart data={d.trend} x="day" xFmt={fmtDayShort}
                series={[{ key: 'net', label: 'صافي المبيعات' }, { key: 'profit', label: 'مجمل الربح' }]} />
            </Card>
            <Card title="ترتيب المندوبين اليوم" bodyClass="">
              {d.reps.length === 0 ? <EmptyState title="لا يوجد مندوبون" icon="users" /> : (
                <TableWrap className="rounded-none border-0">
                  <table className="tbl">
                    <thead><tr><th>#</th><th>المندوب</th><th className="n">الزيارات</th><th className="n">الصافي</th><th className="n">الربح</th></tr></thead>
                    <tbody>
                      {d.reps.map((r: any, i: number) => (
                        <tr key={r.id}>
                          <td className="w-8">
                            <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${i === 0 && Number(r.net) > 0 ? 'bg-accent text-white' : 'bg-surface-3 text-muted'}`}>{i + 1}</span>
                          </td>
                          <td><div className="font-medium">{r.full_name}</div><div className="text-xs text-muted"><span className="num">{fmtInt(r.invoices)}</span> فاتورة</div></td>
                          <td className="n"><span className="num">{fmtInt(r.visits)}</span></td>
                          <td className="n"><Money v={r.net} /></td>
                          <td className="n"><Money v={r.profit} signed /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <ProductTable title="أعلى الأصناف ربحاً" rows={d.topProfit} metric="profit" />
            <ProductTable title="أقل الأصناف ربحاً" rows={d.leastProfit} metric="profit" />
            <ProductTable title="الأكثر سحباً" rows={d.topPulled} metric="qty" />
          </div>
          <p className="text-xs text-muted">كل المبالغ بالدينار الأردني.</p>
        </div>
      )}
    </>
  );
}
