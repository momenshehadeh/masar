'use client';
import { useState } from 'react';
import { DateRange } from '@/components/date-range';
import { Button, Card, EmptyState, ErrorBox, Loading, Money, PageHeader } from '@/components/ui';
import { qs } from '@/lib/api';
import { fmtDecimal, monthStartISO, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function TaxReportPage() {
  const [range, setRange] = useState({ from: monthStartISO(), to: todayISO() });
  const { data: d, error, loading, reload } = useApi<any>(`/accounting/tax-report${qs(range)}`);
  return (
    <>
      <PageHeader title="تقرير ضريبة المبيعات" subtitle="ضريبة المخرجات (المبيعات ناقص الإشعارات الدائنة) ناقص ضريبة المدخلات (المشتريات)"
        actions={<Button variant="secondary" size="sm" icon="print" onClick={() => window.print()}>طباعة</Button>} />
      <Card className="no-print mb-4" bodyClass="p-3"><DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} /></Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !d ? <Loading /> : d && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card p-4"><div className="text-xs text-muted">ضريبة المخرجات</div><div className="mt-1 text-xl font-bold"><Money v={d.outputTax} cur /></div></div>
            <div className="card p-4"><div className="text-xs text-muted">ضريبة المدخلات</div><div className="mt-1 text-xl font-bold"><Money v={d.inputTax} cur /></div></div>
            <div className={`card p-4 ${Number(d.netPayable) < 0 ? 'border-ok/40' : 'border-accent/40'}`}>
              <div className="text-xs text-muted">{Number(d.netPayable) < 0 ? 'رصيد دائن (قابل للاسترداد/الترحيل)' : 'صافي المستحق للدائرة'}</div>
              <div className="mt-1 text-xl font-bold"><Money v={d.netPayable} cur signed /></div>
            </div>
          </div>
          <Card title="حسب الفئة الضريبية" bodyClass="p-0">
            {d.byRate.length === 0 ? <EmptyState title="لا توجد مبيعات في الفترة" icon="invoice" /> : (
              <table className="tbl">
                <thead><tr><th>الفئة</th><th className="n">النسبة</th><th className="n">المبيعات الخاضعة</th><th className="n">الضريبة</th></tr></thead>
                <tbody>
                  {d.byRate.map((r: any) => (
                    <tr key={r.tax_category_code + r.tax_rate}>
                      <td><span className="num">{r.tax_category_code}</span></td>
                      <td className="n"><span className="num">{fmtDecimal(r.tax_rate, 3, { trim: true })}%</span></td>
                      <td className="n"><Money v={r.taxable} /></td>
                      <td className="n font-semibold"><Money v={r.tax} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
