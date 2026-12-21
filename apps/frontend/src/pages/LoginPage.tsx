import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { Button, Field, Input, errorMessage, PasswordInput } from '@/components/ui';
import { LanguageSwitcher, Wordmark } from '@/layouts/AppLayout';

export function LoginPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mfaToken) {
        await api.post('/auth/login/mfa', { mfaToken, code });
      } else {
        const r = await api.post<{ mfaRequired?: boolean; mfaToken?: string }>('/auth/login', { email, password });
        if (r?.mfaRequired && r.mfaToken) { setMfaToken(r.mfaToken); setPassword(''); return; }
      }
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (err) {
      setError(errorMessage(err, t));
      if (mfaToken && err instanceof ApiError && err.code === 'mfa_expired') { setMfaToken(null); setCode(''); }
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 bg-[radial-gradient(ellipse_at_top_right,#e0e7ff_0%,transparent_55%)]">
      <div className="h-1.5 bg-brand-800" />
      <div className="flex items-center justify-between px-6 py-5 sm:px-10">
        <Wordmark dark />
        <LanguageSwitcher />
      </div>
      <div className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-6 pb-12 sm:px-10 lg:grid-cols-[1.1fr_1fr]">
        <div className="hidden lg:block">
          <span className="eyebrow">IVF Coordination</span>
          <h1 className="mt-5 max-w-lg text-5xl font-extrabold leading-[1.05] text-brand-800 xl:text-6xl">{t('auth.subtitle')}</h1>
        </div>
        <form onSubmit={submit} className="card mx-auto w-full max-w-md space-y-5 p-7 sm:p-9">
          <div>
            <span className="eyebrow lg:hidden">IVF Coordination</span>
            <h2 className="mt-2 text-2xl font-extrabold text-brand-800 lg:mt-0">{mfaToken ? t('mfa.loginCode') : t('auth.signIn')}</h2>
          </div>
          {mfaToken ? (
            <>
              <p className="text-sm text-slate-600">{t('mfa.loginHelp')}</p>
              <Field label={t('mfa.loginCode')}><Input autoFocus inputMode="numeric" autoComplete="one-time-code" required maxLength={20} value={code} onChange={(e) => setCode(e.target.value.trim())} className="ltr font-mono tracking-widest" /></Field>
            </>
          ) : (
            <>
              <Field label={t('auth.email')}><Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className="ltr" /></Field>
              <Field label={t('auth.password')}><PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            </>
          )}
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
          <Button type="submit" variant="primary" className="w-full" loading={busy}>{mfaToken ? t('mfa.verify') : t('auth.signIn')}</Button>
          {mfaToken && <button type="button" className="w-full text-center text-xs text-slate-500 hover:underline" onClick={() => { setMfaToken(null); setCode(''); setError(null); }}>{t('common.back')}</button>}
        </form>
      </div>
    </div>
  );
}
