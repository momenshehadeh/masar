'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { BASE_PATH } from './demo';
import { clearSession, get, getStoredUser, getToken, post, setSession } from './api';
import type { Role } from './roles';

export interface Me {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  max_discount_pct: string;
  van_id: string | null;
  van_name: string | null;
  tenant_code: string;
  tenant_name: string;
  /** المزايا الإضافية المفعّلة لشركته */
  features?: string[];
}

interface AuthCtx {
  user: Me | null;
  ready: boolean;
  login: (tenant: string, username: string, password: string) => Promise<Me>;
  logout: () => void;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const token = getToken();
    const stored = getStoredUser<Me>();
    if (token && stored) setUser(stored);
    setReady(true);
    if (token) {
      // تحديث بيانات المستخدم في الخلفية (الدور أو السيارة قد تتغير)
      get<Me>('/auth/me').then((me) => {
        if (me) { setUser(me); setSession(token, me); }
      }).catch(() => undefined);
    }
  }, []);

  const login = useCallback(async (tenant: string, username: string, password: string) => {
    const r = await post<{ token: string; user: Me }>('/auth/login', { tenant: tenant.trim().toLowerCase(), username: username.trim(), password });
    setSession(r.token, r.user);
    try { localStorage.setItem('masar.tenant', tenant.trim().toLowerCase()); } catch { /* ignore */ }
    setUser(r.user);
    return r.user;
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setUser(null);
    window.location.href = `${BASE_PATH}/login`;
  }, []);

  const value = useMemo(() => ({ user, ready, login, logout }), [user, ready, login, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}

export function homeFor(role: Role) {
  return role === 'rep' ? '/rep' : '/dashboard';
}
