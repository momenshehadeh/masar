'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, ErrorBox, Field, Loading, Modal, PageHeader, TableWrap } from '@/components/ui';
import { errMsg, patch, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useReps, useWarehouses, Warehouse } from '@/lib/data';
import { WAREHOUSE_TYPE } from '@/lib/labels';
import { can } from '@/lib/roles';

const empty = { code: '', name: '', type: 'van', vehiclePlate: '', repId: '', isActive: true };

export default function WarehousesPage() {
  const { user } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useWarehouses();
  const reps = useReps();
  const canEdit = can(user?.role, 'warehousesEdit');
  const [edit, setEdit] = useState<Warehouse | 'new' | null>(null);
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);

  function open(w: Warehouse | 'new', type = 'van') {
    setEdit(w);
    setF(w === 'new' ? { ...empty, type } : { code: w.code, name: w.name, type: w.type, vehiclePlate: w.vehicle_plate ?? '', repId: w.rep_id ?? '', isActive: w.is_active });
  }

  async function save() {
    setBusy(true);
    try {
      const body = { code: f.code, name: f.name, vehiclePlate: f.vehiclePlate || null, repId: f.type === 'van' ? f.repId || null : null, isActive: f.isActive };
      if (edit === 'new') await post('/warehouses', { ...body, type: f.type });
      else if (edit) await patch(`/warehouses/${edit.id}`, body);
      toast.success('تم الحفظ');
      setEdit(null);
      reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  const vanTaken = new Set(data?.filter((w) => w.type === 'van' && w.rep_id && (edit === 'new' || w.id !== (edit as Warehouse)?.id)).map((w) => w.rep_id));

  return (
    <>
      <PageHeader title="المستودعات والسيارات" subtitle="الرئيسي بيستلم من الموردين، والثانوي بيتعبّى بسحب من الرئيسي، وكل سيارة مستودع متنقل لمندوب واحد"
        actions={canEdit && <><Button icon="plus" onClick={() => open('new', 'branch')}>مستودع ثانوي</Button><Button icon="plus" variant="secondary" onClick={() => open('new')}>سيارة جديدة</Button></>} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>الرمز</th><th>الاسم</th><th>النوع</th><th>رقم اللوحة</th><th>المندوب</th><th>الحالة</th><th>محتوياته</th><th></th></tr></thead>
            <tbody>
              {data.map((w) => (
                <tr key={w.id}>
                  <td><span className="num text-muted">{w.code}</span></td>
                  <td className="font-medium">{w.name}</td>
                  <td><Badge tone={w.type === 'van' ? 'brand' : w.type === 'damaged' ? 'bad' : 'neutral'}>{WAREHOUSE_TYPE[w.type]}</Badge></td>
                  <td><span className="num">{w.vehicle_plate ?? '—'}</span></td>
                  <td>{w.rep_name ?? (w.type === 'van' ? <span className="text-warn">غير مخصصة</span> : '—')}</td>
                  <td>{w.is_active ? <Badge tone="ok" dot>فعّال</Badge> : <Badge>موقوف</Badge>}</td>
                  <td><div className="flex flex-wrap gap-x-3 text-xs font-medium text-brand-fg">
                    <Link className="hover:underline" href={`/stock?wh=${w.id}`}>الأصناف</Link>
                    <Link className="hover:underline" href={`/stock/documents?wh=${w.id}`}>الاستلام والسحب</Link>
                    <Link className="hover:underline" href={`/stock/movements?wh=${w.id}`}>الحركات</Link>
                    {w.type === 'branch' && w.is_active && can(user?.role, 'transfers') && <Link className="hover:underline" href={`/stock/transfer?type=transfer&to=${w.id}`}>سحب إليه</Link>}
                  </div></td>
                  <td className="text-left">{canEdit && <Button size="sm" variant="ghost" icon="edit" onClick={() => open(w)}>تعديل</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'مستودع / سيارة جديدة' : 'تعديل المستودع'}
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>إلغاء</Button><Button loading={busy} onClick={save} disabled={!f.code || !f.name}>حفظ</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="النوع">
            <select className="input" value={f.type} disabled={edit !== 'new'} onChange={(e) => setF({ ...f, type: e.target.value })}>
              {Object.entries(WAREHOUSE_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="الرمز" required><input className="input" dir="ltr" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder={f.type === 'van' ? 'VAN4' : 'WH2'} /></Field>
          <Field label="الاسم" required className="sm:col-span-2"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          {f.type === 'van' && <>
            <Field label="رقم اللوحة"><input className="input" dir="ltr" value={f.vehiclePlate} onChange={(e) => setF({ ...f, vehiclePlate: e.target.value })} placeholder="12-34567" /></Field>
            <Field label="المندوب">
              <select className="input" value={f.repId} onChange={(e) => setF({ ...f, repId: e.target.value })}>
                <option value="">— بدون —</option>
                {reps.data?.map((r) => <option key={r.id} value={r.id} disabled={vanTaken.has(r.id)}>{r.full_name}{vanTaken.has(r.id) ? ' (لديه سيارة)' : ''}</option>)}
              </select>
            </Field>
          </>}
          {edit !== 'new' && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> فعّال</label>
          )}
        </div>
      </Modal>
    </>
  );
}
