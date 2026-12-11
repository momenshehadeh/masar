'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Badge, Button, Card, ErrorBox, Loading, Money, PageHeader, Qty } from '@/components/ui';
import { fmtDate, fmtDateTime, fmtDecimal } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { STOCK_DOC_TYPE } from '@/lib/labels';

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><div className="text-xs text-muted">{label}</div><div className="font-medium">{children || '—'}</div></div>;
}

export default function PurchasePage() {
  const { id } = useParams<{ id: string }>();
  const { data: d, error, loading } = useApi<any>(`/purchases/${id}`);
  if (error) return <ErrorBox message={error} />;
  if (loading || !d) return <Loading />;
  const ret = d.type === 'purchase_return';
  const total = (Number(d.total_cost) + Number(d.input_tax)).toFixed(3);
  return (
    <>
      <PageHeader back="/purchases" title={<>{STOCK_DOC_TYPE[d.type]} <span className="num">{d.number}</span></>}
        subtitle={<span className="num">{fmtDateTime(d.doc_date)}{d.created_by_name ? ` · ${d.created_by_name}` : ''}</span>}
        actions={<Button variant="secondary" icon="print" onClick={() => window.print()}>طباعة</Button>} />
      <div className="space-y-5">
        <Card bodyClass="grid grid-cols-2 gap-4 p-4 text-sm md:grid-cols-4">
          <Info label="المورد">{d.supplier_id ? <Link href={`/suppliers/${d.supplier_id}`} className="text-brand-fg hover:underline">{d.supplier_name}</Link> : d.supplier_name}</Info>
          <Info label={ret ? 'من المستودع' : 'المستودع'}>{ret ? d.from_warehouse : d.to_warehouse}</Info>
          <Info label={ret ? 'الفاتورة الأصلية / المرجع' : 'رقم فاتورة المورد'}>{d.reference && <span className="num">{d.reference}</span>}</Info>
          {!ret && <Info label="تاريخ الاستحقاق">{d.due_date && <span className="num">{fmtDate(d.due_date)}</span>}</Info>}
          {d.notes && <div className="col-span-2"><div className="text-xs text-muted">{ret ? 'سبب الإرجاع' : 'ملاحظات'}</div><div>{d.notes}</div></div>}
        </Card>
        <Card title="الأصناف" bodyClass="p-0 overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>الرمز</th><th>الصنف</th><th className="n">الكمية</th><th className="n">{ret ? 'سعر الوحدة الأساسية' : 'تكلفة الوحدة الأساسية'}</th><th className="n">القيمة</th><th className="n">الضريبة</th><th>الدفعة</th><th>الانتهاء</th></tr></thead>
            <tbody>
              {d.lines.map((l: any, i: number) => (
                <tr key={i}>
                  <td><span className="num text-muted">{l.sku}</span></td>
                  <td className="font-medium">{l.product_name}</td>
                  <td className="n"><Qty v={String(l.qty).replace('-', '')} unit={l.unit_name} /></td>
                  <td className="n"><span className="num">{fmtDecimal(l.unit_cost, 4)}</span></td>
                  <td className="n"><Money v={l.amount} /></td>
                  <td className="n text-muted">{Number(l.tax_amount) ? <><Money v={l.tax_amount} /> <span className="text-xs">({fmtDecimal(l.tax_rate, 0)}%)</span></> : '—'}</td>
                  <td>{l.batch_no ? <Badge tone="info"><span className="num">{l.batch_no}</span></Badge> : '—'}</td>
                  <td><span className="num">{l.expiry_date ? fmtDate(l.expiry_date) : '—'}</span></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={4}>قبل الضريبة</td><td className="n"><Money v={d.total_cost} /></td><td colSpan={3} /></tr>
              <tr><td colSpan={4}>ضريبة المدخلات</td><td className="n"><Money v={d.input_tax} /></td><td colSpan={3} /></tr>
              <tr><td colSpan={4}>{ret ? 'يُخصم من ذمة المورد' : 'الإجمالي على ذمة المورد'}</td><td className="n font-bold"><Money v={total} cur /></td><td colSpan={3} /></tr>
            </tfoot>
          </table>
        </Card>
      </div>
    </>
  );
}
