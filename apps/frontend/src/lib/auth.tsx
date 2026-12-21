import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Permission, Language } from '@ivf/shared';
import { api, setUnauthorizedHandler } from './api';
import { setLanguage } from '@/i18n';

export interface Me {
  id: string;
  email: string;
  name: string;
  interfaceLanguage: Language;
  roles: string[];
  permissions: Permission[];
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  hasCalendarFeed?: boolean;
}

const Ctx = createContext<{ me: Me | null; loading: boolean; can: (p: Permission) => boolean; refresh: () => void }>({
  me: null, loading: true, can: () => false, refresh: () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>('/auth/me'), retry: false, staleTime: 5 * 60_000 });
  useEffect(() => {
    setUnauthorizedHandler(() => {
      qc.setQueryData(['me'], null);
      qc.removeQueries({ predicate: (x) => x.queryKey[0] !== 'me' });
    });
  }, [qc]);
  // Apply the user's saved interface language once after login.
  useEffect(() => {
    if (q.data?.interfaceLanguage) {
      try { if (!localStorage.getItem('ivf.lang')) void setLanguage(q.data.interfaceLanguage); } catch { /* ignore */ }
    }
  }, [q.data?.interfaceLanguage]);
  const me = q.data ?? null;
  return (
    <Ctx.Provider value={{ me, loading: q.isLoading, can: (p) => !!me?.permissions.includes(p), refresh: () => void q.refetch() }}>
      {children}
    </Ctx.Provider>
  );
}
export const useAuth = () => useContext(Ctx);
