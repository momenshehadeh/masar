'use client';
import { useParams } from 'next/navigation';
import { Badge, Button, Card, ErrorBox, Loading, Money, PageHeader, Qty } from '@/components/ui';
import { fmtDate, fmtDateTime, fmtDecimal } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { STOCK_DOC_TYPE } from '@/lib/labels';

export default function StockDocumentPage() {
  const { id } = useParams<{ id: string }>();
  const { data: d, error, loading } = useApi<any>(`/stock/documents/${id}`);
  if (error) return <ErrorBox message={error} />;
  if (loading || !d) return <Loading />;
  return (
    <>
      <PageHeader back="/stock/documents" title={<>{STOCK_DOC_TYPE[d.type]} <span className="num">{d.number}</span></>}
        subtitle={<span className="num">{fmtDateTime(d.doc_date)}</span>} actions={<Button variant="secondary" icon="print" onClick={() => window.print()}>طباعة</Button>} />
      <div className="space-y-5">
        <Card bodyClass="grid grid-cols-2 gap-4 p-4 md:grid-cols-4 text-sm">
          {d.type !== 'receipt' && <div><div className="text-xs text-muted">من</div><div className="font-medium">{d.from_warehouse}</div></div>}
          <div><div className="text-xs text-muted">{d.type === 'receipt' ? 'المستودع' : 'إلى'}</div><div className="font-medium">{d.to_warehouse}</div></div>
          {d.supplier_name && <div><div className="text-xs text-muted">المورد</div><div className="font-medium">{d.supplier_name}</div></div>}
          {d.reference && <div><div className="text-xs text-muted">المرجع</div><div className="num font-medium">{d.reference}</div></div>}
          {Number(d.total_cost) !== 0 && <div><div className="text-xs text-muted">إجمالي التكلفة</div><div className="font-medium"><Money v={d.total_cost} cur signed /></div></div>}
          {Number(d.input_tax) !== 0 && <div><div className="text-xs text-muted">ضريبة المدخلات</div><div className="font-medium"><Money v={d.input_tax} cur /></div></div>}
          {d.notes && <div className="col-span-2"><div className="text-xs text-muted">ملاحظات</div><div>{d.notes}</div></div>}
        </Card>
        <Card title="الأسطر" bodyClass="p-0 overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>الرمز</th><th>الصنف</th><th className="n">الكمية</th><th className="n">بالوحدة الأساسية</th><th className="n">تكلفة الوحدة الأساسية</th><th>الدفعة</th><th>الإنتاج</th><th>الانتهاء</th></tr></thead>
            <tbody>
              {d.lines.map((l: any, i: number) => (
                <tr key={i}>
                  <td><span className="num text-muted">{l.sku}</span></td>
                  <td className="font-medium">{l.product_name}</td>
                  <td className="n"><Qty v={l.qty} unit={l.unit_name} /></td>
                  <td className="n"><Qty v={l.base_qty} /></td>
                  <td className="n"><span className="num">{fmtDecimal(l.unit_cost, 4)}</span></td>
                  <td>{l.batch_no ? <Badge tone="info"><span className="num">{l.batch_no}</span></Badge> : '—'}</td>
                  <td><span className="num">{l.production_date ? fmtDate(l.production_date) : '—'}</span></td>
                  <td><span className="num">{l.expiry_date ? fmtDate(l.expiry_date) : '—'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
