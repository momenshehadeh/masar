'use client';
import { createContext, useCallback, useContext, useState } from 'react';

type Kind = 'success' | 'error' | 'info';
interface Toast { id: number; kind: Kind; message: string }
interface Ctx { push: (kind: Kind, message: string) => void; success: (m: string) => void; error: (m: string) => void; info: (m: string) => void }

const ToastCtx = createContext<Ctx | null>(null);
let seq = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Kind, message: string) => {
    const id = seq++;
    setItems((xs) => [...xs.slice(-3), { id, kind, message }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 4000);
  }, []);
  const value: Ctx = {
    push,
    success: (m) => push('success', m),
    error: (m) => push('error', m),
    info: (m) => push('info', m),
  };
  const styles: Record<Kind, string> = {
    success: 'border-ok/40 bg-ok-soft text-ok',
    error: 'border-bad/40 bg-bad-soft text-bad',
    info: 'border-info/40 bg-info-soft text-info',
  };
  const icons: Record<Kind, string> = { success: '✓', error: '!', info: 'i' };
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="no-print pointer-events-none fixed inset-x-0 top-3 z-[100] flex flex-col items-center gap-2 px-4" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'}
            className={`toast-in pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-lg border px-4 py-3 text-sm font-medium shadow-lg ${styles[t.kind]}`}>
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-xs">{icons[t.kind]}</span>
            <span className="flex-1 text-fg">{t.message}</span>
            <button className="text-muted hover:text-fg" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))} aria-label="إغلاق">×</button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const c = useContext(ToastCtx);
  if (!c) throw new Error('useToast outside ToastProvider');
  return c;
}
