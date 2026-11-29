'use client';
import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Button, Field, Modal } from '@/components/ui';
import { errMsg, post } from '@/lib/api';

/** أزرار الاعتماد والرفض (الرفض يتطلب سبباً) */
export function DecideButtons({ ret, onDone, size = 'md' }: { ret: { id: string; number: string }; onDone: (r: any) => void; size?: 'sm' | 'md' }) {
  const toast = useToast();
  const [mode, setMode] = useState<'approve' | 'reject' | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function go() {
    if (mode === 'reject' && !note.trim()) { toast.error('سبب الرفض مطلوب'); return; }
    setBusy(true);
    try {
      const r = await post(`/returns/${ret.id}/${mode}`, { note: note.trim() || null });
      toast.success(mode === 'approve' ? `تم اعتماد ${ret.number}${r.credit_note_number ? ` — إشعار دائن ${r.credit_note_number}` : ''}` : `تم رفض ${ret.number}`);
      setMode(null);
      setNote('');
      onDone(r);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <Button size={size} variant="success" icon="check" onClick={(e) => { e.stopPropagation(); setMode('approve'); }}>اعتماد</Button>
      <Button size={size} variant="secondary" icon="ban" className="!text-bad" onClick={(e) => { e.stopPropagation(); setMode('reject'); }}>رفض</Button>
      <Modal open={!!mode} onClose={() => setMode(null)} title={mode === 'approve' ? `اعتماد ${ret.number}` : `رفض ${ret.number}`}
        footer={<>
          <Button variant="secondary" onClick={() => setMode(null)}>إلغاء</Button>
          <Button variant={mode === 'approve' ? 'success' : 'danger'} loading={busy} onClick={go}>{mode === 'approve' ? 'تأكيد الاعتماد' : 'تأكيد الرفض'}</Button>
        </>}>
        <div onClick={(e) => e.stopPropagation()} className="space-y-3">
          <p className="text-sm text-muted">
            {mode === 'approve'
              ? 'سيُصدر إشعار دائن ويُعاد الصنف للسيارة (المرتجع) أو لمستودع التوالف (التالف) ويُسجل القيد المحاسبي. لا يمكن التراجع.'
              : 'لن يكون لهذا المستند أي أثر مخزني أو محاسبي.'}
          </p>
          <Field label={mode === 'reject' ? 'سبب الرفض' : 'ملاحظة (اختياري)'} required={mode === 'reject'}>
            <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} autoFocus maxLength={500} />
          </Field>
        </div>
      </Modal>
    </>
  );
}
