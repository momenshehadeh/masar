/** تخزين دائم على الجهاز (IndexedDB): الجلسة والبيانات المحمّلة والمستندات بانتظار المزامنة */
const NAME = 'masar-rep';
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(NAME, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('kv');
        r.result.createObjectStore('docs', { keyPath: 'localId' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const kv = {
  get: <T>(k: string) => tx<T | undefined>('kv', 'readonly', (s) => s.get(k) as IDBRequest<T | undefined>),
  set: (k: string, v: unknown) => tx('kv', 'readwrite', (s) => s.put(v, k)).then(() => undefined),
  del: (k: string) => tx('kv', 'readwrite', (s) => s.delete(k)).then(() => undefined),
};

export const docsDb = {
  all: <T>() => tx<T[]>('docs', 'readonly', (s) => s.getAll() as IDBRequest<T[]>),
  get: <T>(id: string) => tx<T | undefined>('docs', 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>),
  put: (d: { localId: string }) => tx('docs', 'readwrite', (s) => s.put(d)).then(() => undefined),
  del: (id: string) => tx('docs', 'readwrite', (s) => s.delete(id)).then(() => undefined),
};
