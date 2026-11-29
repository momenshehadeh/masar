'use client';
import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge, Button, ErrorBox, Field, Loading, Modal, Money, PageHeader, TableWrap } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { ACCOUNT_TYPE } from '@/lib/labels';

export default function AccountsPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any[]>('/accounting/accounts');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ code: '', name: '', type: 'expense' });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await post('/accounting/accounts', f); toast.success('تمت إضافة الحساب'); setOpen(false); setF({ code: '', name: '', type: 'expense' }); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  const groups = Object.keys(ACCOUNT_TYPE);
  return (
    <>
      <PageHeader title="دليل الحسابات" subtitle="الحسابات النظامية مربوطة بالقيود التلقائية" actions={<Button icon="plus" onClick={() => setOpen(true)}>حساب جديد</Button>} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>الرمز</th><th>الحساب</th><th>النوع</th><th className="n">مدين</th><th className="n">دائن</th><th className="n">الرصيد</th></tr></thead>
            {groups.map((g) => {
              const rows = data.filter((a) => a.type === g);
              if (!rows.length) return null;
              return (
                <tbody key={g}>
                  <tr><td colSpan={6} className="bg-surface-2 text-xs font-semibold text-muted">{ACCOUNT_TYPE[g]}</td></tr>
                  {rows.map((a) => (
                    <tr key={a.id}>
                      <td><span className="num font-medium">{a.code}</span></td>
                      <td>{a.name} {a.system_key && <Badge tone="brand" className="ms-1">نظامي</Badge>}</td>
                      <td className="text-xs text-muted">{ACCOUNT_TYPE[a.type]}</td>
                      <td className="n"><Money v={a.debit} /></td>
                      <td className="n"><Money v={a.credit} /></td>
                      <td className="n font-semibold"><Money v={a.balance} signed /></td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </TableWrap>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="حساب جديد"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>إلغاء</Button><Button loading={busy} disabled={!f.code || !f.name} onClick={save}>حفظ</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="الرمز" required><input className="input" dir="ltr" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="5302" /></Field>
          <Field label="النوع"><select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{groups.map((g) => <option key={g} value={g}>{ACCOUNT_TYPE[g]}</option>)}</select></Field>
          <Field label="اسم الحساب" required className="sm:col-span-2"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="مصاريف وقود" /></Field>
        </div>
      </Modal>
    </>
  );
}
