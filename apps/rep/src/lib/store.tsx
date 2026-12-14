import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { uuid } from '@/lib/geo';
import { derive, type View } from './derive';
import { ApiFail, NetError, normalizeServer, request } from './http';
import { docsDb, kv } from './idb';
import type { Bundle, LocalDoc, Session } from './types';

const ENDPOINT: Record<LocalDoc['type'], string> = { invoice: '/invoices', payment: '/payments', return: '/returns', visit: '/rep/visits', order: '/orders' };
const SYNC_EVERY_MS = 45_000;

/** داخل تطبيق الأندرويد الصفحة محلية، فعنوان الخادم يُكتب مرة عند أول دخول؛ على الويب هو نفس الموقع */
export const isNative = () => !!(window as any).Capacitor?.isNativePlatform?.();

export interface SyncState { running: boolean; lastOkAt: string | null; lastError: string | null; online: boolean }

interface Store {
  ready: boolean;
  session: Session | null;
  bundle: Bundle | null;
  view: View | null;
  docs: LocalDoc[];             // مستندات المستخدم الحالي فقط، الأحدث أولاً
  pending: number;
  rejected: number;
  sync: SyncState;
  lastServer: string;
  login(server: string, tenant: string, username: string, password: string): Promise<void>;
  logout(): Promise<void>;
  addDoc(d: Omit<LocalDoc, 'localId' | 'userKey' | 'ref' | 'createdAt' | 'status'> & { localId?: string }): Promise<LocalDoc>;
  discard(localId: string): Promise<void>;
  retry(localId: string): Promise<void>;
  syncNow(): Promise<void>;
}

const Ctx = createContext<Store | null>(null);
export const useStore = () => useContext(Ctx)!;

/** رقم مؤقت يظهر للعميل حتى يصدر الرقم الرسمي من الخادم، مثل K7Q-0004 */
async function nextRef(): Promise<string> {
  let device = await kv.get<string>('device');
  if (!device) { device = uuid(); await kv.set('device', device); }
  const n = ((await kv.get<number>('seq')) ?? 0) + 1;
  await kv.set('seq', n);
  const tag = device.replace(/-/g, '').slice(0, 3).toUpperCase();
  return `${tag}-${String(n).padStart(4, '0')}`;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [allDocs, setAllDocs] = useState<LocalDoc[]>([]);
  const [lastServer, setLastServer] = useState('');
  const [sync, setSync] = useState<SyncState>({ running: false, lastOkAt: null, lastError: null, online: navigator.onLine });
  const syncing = useRef(false);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    (async () => {
      const [s, b, docs, last, lastOk] = await Promise.all([
        kv.get<Session>('session'), kv.get<Bundle>('bundle'), docsDb.all<LocalDoc>(), kv.get<string>('lastServer'), kv.get<string>('lastOkAt'),
      ]);
      setSession(s ?? null);
      setBundle(s && b ? b : null);
      setAllDocs(docs);
      setLastServer(last ?? (isNative() ? (import.meta.env.VITE_DEFAULT_SERVER ?? '') : location.origin));
      setSync((x) => ({ ...x, lastOkAt: lastOk ?? null }));
      setReady(true);
    })();
  }, []);

  const saveDoc = useCallback(async (d: LocalDoc) => {
    await docsDb.put(d);
    setAllDocs((xs) => [...xs.filter((x) => x.localId !== d.localId), d]);
  }, []);

  const saveSession = useCallback(async (s: Session | null) => {
    if (s) await kv.set('session', s); else await kv.del('session');
    setSession(s);
  }, []);

  const fetchBundle = useCallback(async (s: Session) => {
    const b = await request<Bundle>(s.server, s.token, '/rep/offline-bundle', { timeoutMs: 60000 });
    b.fetchedAt = new Date().toISOString();
    await kv.set('bundle', b);
    setBundle(b);
    return b;
  }, []);

  const syncNow = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || s.needsLogin || syncing.current) return;
    syncing.current = true;
    setSync((x) => ({ ...x, running: true }));
    try {
      const queue = (await docsDb.all<LocalDoc>())
        .filter((d) => d.userKey === s.userKey && d.status === 'pending')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      for (const doc of queue) {
        const d: LocalDoc = { ...doc, payload: structuredClone(doc.payload), attempts: (doc.attempts ?? 0) + 1 };
        try {
          // صور التوالف تُرفع أولاً، ويُحفظ رابط كل صورة حتى لا تُرفع مرتين
          for (const [i, blob] of Object.entries(d.photos ?? {})) {
            const form = new FormData();
            form.append('file', blob, `damage-${d.localId}-${i}.jpg`);
            const up = await request<{ url: string }>(s.server, s.token, '/uploads', { method: 'POST', form, timeoutMs: 60000 });
            d.payload.lines[Number(i)].photoUrl = up.url;
            delete d.photos![Number(i)];
            await saveDoc(d);
          }
          // فاتورة من طلبية سُجلت على الجهاز: رقم الطلبية على الخادم يُعرف بعد إرسالها (تُرسل قبلها لأنها أقدم)
          const body = { ...d.payload };
          if (body.orderLocalId) {
            const od = await docsDb.get<LocalDoc>(body.orderLocalId);
            if (od?.server?.id) body.orderId = od.server.id;
            delete body.orderLocalId;
          }
          const r = await request<any>(s.server, s.token, ENDPOINT[d.type], { method: 'POST', body: { ...body, clientUuid: d.localId, occurredAt: d.createdAt } });
          await saveDoc({
            ...d, status: 'synced', error: undefined, syncedAt: new Date().toISOString(),
            server: { id: r.id, number: r.number ?? '', status: r.status, total: r.total ?? r.amount },
          });
        } catch (e) {
          if (e instanceof ApiFail && e.status === 401) {
            await saveSession({ ...s, needsLogin: true });
            throw e;
          }
          if (e instanceof ApiFail) await saveDoc({ ...d, status: 'rejected', error: e.message });
          else throw e;
        }
      }
      await fetchBundle(s);
      const now = new Date().toISOString();
      await kv.set('lastOkAt', now);
      setSync((x) => ({ ...x, running: false, lastOkAt: now, lastError: null, online: true }));
    } catch (e) {
      const msg = e instanceof NetError ? 'لا يوجد اتصال — ستتم المزامنة تلقائياً عند عودة الإنترنت' : (e as Error).message;
      setSync((x) => ({ ...x, running: false, lastError: msg, online: !(e instanceof NetError) && navigator.onLine }));
    } finally {
      syncing.current = false;
    }
  }, [fetchBundle, saveDoc, saveSession]);

  // مزامنة عند الفتح، وعند عودة الإنترنت، وكل 45 ثانية، وعند الرجوع للتطبيق
  useEffect(() => {
    if (!session || session.needsLogin) return;
    syncNow();
    const t = setInterval(syncNow, SYNC_EVERY_MS);
    const online = () => { setSync((x) => ({ ...x, online: true })); syncNow(); };
    const offline = () => setSync((x) => ({ ...x, online: false }));
    const visible = () => { if (document.visibilityState === 'visible') syncNow(); };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [session, syncNow]);

  const login = useCallback(async (serverIn: string, tenant: string, username: string, password: string) => {
    const server = normalizeServer(serverIn);
    const r = await request<{ token: string; user: Session['user'] }>(server, null, '/auth/login', { method: 'POST', body: { tenant, username, password } });
    if (r.user.role !== 'rep') throw new ApiFail(403, 'NOT_REP', 'هذا التطبيق للمندوبين فقط. المدراء والمحاسبون يستخدمون لوحة الإدارة من المتصفح.');
    const s: Session = { server, token: r.token, user: r.user, userKey: `${r.user.tenant_code}/${r.user.id}` };
    // تحميل البيانات شرط لإكمال الدخول، حتى يعمل التطبيق بعدها بدون إنترنت
    const prev = await kv.get<Session>('session');
    await fetchBundle(s);
    if (prev && prev.userKey !== s.userKey) await kv.del('lastOkAt');
    await kv.set('lastServer', server);
    setLastServer(server);
    await saveSession(s);
  }, [fetchBundle, saveSession]);

  const logout = useCallback(async () => {
    await kv.del('bundle');
    setBundle(null);
    await saveSession(null);
  }, [saveSession]);

  const addDoc: Store['addDoc'] = useCallback(async (input) => {
    const s = sessionRef.current!;
    const d: LocalDoc = { ...input, localId: input.localId ?? uuid(), userKey: s.userKey, ref: await nextRef(), createdAt: new Date().toISOString(), status: 'pending' };
    await saveDoc(d);
    setTimeout(syncNow, 50);
    return d;
  }, [saveDoc, syncNow]);

  const discard = useCallback(async (id: string) => {
    await docsDb.del(id);
    setAllDocs((xs) => xs.filter((x) => x.localId !== id));
  }, []);

  const retry = useCallback(async (id: string) => {
    const d = allDocs.find((x) => x.localId === id);
    if (!d) return;
    await saveDoc({ ...d, status: 'pending', error: undefined });
    setTimeout(syncNow, 50);
  }, [allDocs, saveDoc, syncNow]);

  const docs = useMemo(
    () => (session ? allDocs.filter((d) => d.userKey === session.userKey).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : []),
    [allDocs, session],
  );
  const view = useMemo(() => (bundle ? derive(bundle, docs) : null), [bundle, docs]);

  const value: Store = {
    ready, session, bundle, view, docs, sync, lastServer,
    pending: docs.filter((d) => d.status === 'pending').length,
    rejected: docs.filter((d) => d.status === 'rejected').length,
    login, logout, addDoc, discard, retry, syncNow,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
