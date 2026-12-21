import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard, Users, CalendarDays, Plane, Stethoscope, FileText, ScanLine, ListChecks, MessageSquare, FileSpreadsheet, Settings, LogOut, Menu, X,
} from 'lucide-react';
import type { Language } from '@ivf/shared';
import { setLanguage } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLiveUpdates } from '@/lib/liveUpdates';
import { cx } from '@/components/ui';

const NAV = [
  { to: '/', key: 'dashboard', icon: LayoutDashboard, end: true },
  { to: '/clients', key: 'clients', icon: Users },
  { to: '/appointments', key: 'appointments', icon: CalendarDays },
  { to: '/travel', key: 'travel', icon: Plane },
  { to: '/treatments', key: 'treatments', icon: Stethoscope },
  { to: '/documents', key: 'documents', icon: FileText },
  { to: '/scan', key: 'scan', icon: ScanLine, perm: 'documents:write' as const },
  { to: '/pending', key: 'pending', icon: ListChecks },
  { to: '/communications', key: 'communications', icon: MessageSquare },
  { to: '/reports', key: 'reports', icon: FileSpreadsheet, perm: 'reports:export' as const },
  { to: '/settings', key: 'settings', icon: Settings },
] as const;

/** Generic text logo, used when no clinic logo is supplied. */
export function Wordmark({ dark, large }: { dark?: boolean; large?: boolean }) {
  return (
    <span dir="ltr" className={cx('inline-flex flex-col font-extrabold leading-[0.95]', large ? 'text-3xl' : 'text-lg')}>
      <span className="text-copper-500">IVF</span>
      <span className={dark ? 'text-brand-800' : 'text-white'}>Coordination</span>
    </span>
  );
}

export function LanguageSwitcher({ compact }: { compact?: boolean }) {
  const { i18n } = useTranslation();
  const { me } = useAuth();
  const change = async (l: Language) => {
    await setLanguage(l);
    if (me) api.patch('/auth/me', { interfaceLanguage: l }).catch(() => {});
  };
  return (
    <div className={cx('inline-flex shrink-0 rounded-full border border-slate-200 bg-white p-0.5 text-xs', compact && 'text-[11px]')} role="group" aria-label="Language">
      {(['fr', 'ar', 'en', 'tr'] as const).map((l) => (
        <button key={l} type="button" onClick={() => change(l)} aria-pressed={i18n.language === l}
          className={cx('rounded-full px-2.5 py-1 font-semibold transition', i18n.language === l ? 'bg-brand-800 text-white' : 'text-slate-500 hover:text-brand-800')}>
          {l === 'fr' ? 'FR' : l === 'ar' ? 'عربي' : l === 'tr' ? 'TR' : 'EN'}
        </button>
      ))}
    </div>
  );
}

export function AppLayout() {
  const { t } = useTranslation();
  const { me, can } = useAuth();
  const qc = useQueryClient();
  useLiveUpdates();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [logoOk, setLogoOk] = useState(true);
  const { data: system } = useQuery({ queryKey: ['system'], queryFn: () => api.get<{ clinic: { clinicName: string } }>('/settings/system'), staleTime: 10 * 60_000 });
  const clinicName = system?.clinic.clinicName ?? t('nav.appName');
  const logout = async () => {
    await api.post('/auth/logout').catch(() => {});
    // Set "me" to null rather than qc.clear(): clear() leaves mounted observers holding the old user,
    // so the router saw a logged-in user and bounced /login straight back to the dashboard.
    qc.setQueryData(['me'], null);
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    nav('/login', { replace: true });
  };
  const items = NAV.filter((n) => !('perm' in n) || can(n.perm));
  const sidebar = (
    <nav className="flex h-full flex-col">
      <div className="px-5 pb-4 pt-6">
        {/* Drop the clinic logo at apps/frontend/public/clinic-logo.png to show it here; otherwise the text wordmark. */}
        {logoOk ? (
          <span className="inline-block rounded-2xl bg-white px-3 py-2"><img src="/clinic-logo.png" onError={() => setLogoOk(false)} alt={clinicName} className="h-11 w-auto" /></span>
        ) : <Wordmark />}
        <span className="mt-3 block text-[11px] font-bold uppercase tracking-[0.14em] text-copper-400 rtl:tracking-normal">{t('nav.appName')}</span>
      </div>
      <ul className="flex-1 space-y-0.5 overflow-y-auto px-3">
        {items.map(({ to, key, icon: Icon, ...rest }) => (
          <li key={to}>
            <NavLink to={to} end={'end' in rest} onClick={() => setOpen(false)}
              className={({ isActive }) => cx('group flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium transition-colors lg:py-2', isActive ? 'bg-copper-500 font-bold text-white shadow-copper' : 'text-brand-100 hover:bg-white/[0.07] hover:text-white')}>
              <Icon className="h-[18px] w-[18px] shrink-0 opacity-90" />{t(`nav.${key}`)}
            </NavLink>
          </li>
        ))}
      </ul>
      <div className="m-3 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-xs text-brand-100">
        <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-copper-100 text-sm font-bold text-copper-800">
          {me?.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium text-white">{me?.name}</div>
          <div className="truncate">{me?.roles.map((r) => t(`enums.role.${r}`)).join(', ')}</div>
        </div>
        <button type="button" onClick={logout} title={t('nav.logout')} aria-label={t('nav.logout')} className="rounded-md p-1.5 text-brand-100 hover:bg-white/10 hover:text-white"><LogOut className="h-4 w-4" /></button>
      </div>
    </nav>
  );
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 bg-brand-800 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 start-0 w-72 max-w-[85vw] bg-brand-800 shadow-2xl">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/85 px-4 py-3 backdrop-blur-md sm:px-6">
          <button type="button" className="-ms-1.5 rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(!open)} aria-label="menu" aria-expanded={open}>
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <span className="flex min-w-0 flex-1 items-center lg:hidden"><Wordmark dark /></span>
          <div className="hidden flex-1 lg:block" />
          <LanguageSwitcher />
        </header>
        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8"><Outlet /></main>
      </div>
    </div>
  );
}
