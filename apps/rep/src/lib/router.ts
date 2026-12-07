import { useEffect, useState } from 'react';

function read() {
  const raw = decodeURI(window.location.hash.slice(1)) || '/';
  const [path, search = ''] = raw.split('?');
  return { path: path || '/', query: new URLSearchParams(search) };
}

export function useRoute() {
  const [r, setR] = useState(read);
  useEffect(() => {
    const on = () => { setR(read()); window.scrollTo({ top: 0 }); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  const url = `${window.location.pathname}${window.location.search}#${path}`;
  if (opts.replace) {
    window.history.replaceState(null, '', url);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else window.location.hash = path;
}

/** يطابق مساراً مثل /c/:id/invoice ويعيد المعاملات */
export function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/'); const b = path.split('/');
  if (a.length !== b.length) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) out[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return out;
}
