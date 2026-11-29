'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, errMsg, get } from './api';

/** جلب بيانات بسيط: يعيد التحميل عند تغيّر المسار، ويتيح reload */
export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path);
  const [tick, setTick] = useState(0);
  const pathRef = useRef(path);
  pathRef.current = path;

  useEffect(() => {
    if (!path) { setLoading(false); return; }
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    get<T>(path, ctrl.signal)
      .then((d) => { if (pathRef.current === path) { setData(d); setLoading(false); } })
      .catch((e) => {
        if (e?.name === 'AbortError') return;
        setError(errMsg(e));
        setErrorCode(e instanceof ApiError ? e.code : null);
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [path, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, errorCode, loading, reload, setData };
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
