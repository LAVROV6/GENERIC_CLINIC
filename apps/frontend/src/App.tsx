import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { AppLayout } from './layouts/AppLayout';
import { Spinner } from './components/ui';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { ClientsPage } from './pages/ClientsPage';
import { ClientDetailPage } from './pages/ClientDetailPage';
import { AppointmentsPage } from './pages/AppointmentsPage';
import { TravelPage } from './pages/TravelPage';
import { TreatmentsPage } from './pages/TreatmentsPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { PendingPage } from './pages/PendingPage';
import { CommunicationsPage } from './pages/CommunicationsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ScanPage } from './pages/ScanPage';
import { MfaRequiredScreen } from './features/FeaturePack';
import { LanguageSwitcher } from './layouts/AppLayout';
import { api } from './lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

function MfaGate() {
  const qc = useQueryClient();
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-slate-50 p-4">
      <div className="flex items-center justify-end gap-3">
        <LanguageSwitcher />
        <button type="button" className="text-sm text-slate-600 hover:underline" onClick={async () => { await api.post('/auth/logout').catch(() => {}); qc.setQueryData(['me'], null); }}>{t('nav.logout')}</button>
      </div>
      <MfaRequiredScreen />
    </div>
  );
}

export function App() {
  const { me, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!me) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  if (me.mfaRequired && !me.mfaEnabled) return <MfaGate />;
  return (
    <Routes>
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="clients" element={<ClientsPage />} />
        <Route path="clients/:id" element={<ClientDetailPage />} />
        <Route path="appointments" element={<AppointmentsPage />} />
        <Route path="travel" element={<TravelPage />} />
        <Route path="treatments" element={<TreatmentsPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="scan" element={<ScanPage />} />
        <Route path="pending" element={<PendingPage />} />
        <Route path="communications" element={<CommunicationsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
