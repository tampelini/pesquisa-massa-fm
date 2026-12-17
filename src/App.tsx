import { lazy, Suspense, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MassaApp } from './totem/MassaApp';
import { useMassa } from './core/store';
import { startBackgroundSync } from './core/sync';

const AdminApp = lazy(() => import('./admin/AdminApp'));
const DashboardApp = lazy(() => import('./dashboard/DashboardApp'));

function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

/** Três rotas: o totem (padrão), o painel administrativo em #/admin e o dashboard em #/dashboard. */
function Router() {
  const { ready } = useMassa();
  const hash = useHashRoute();
  const isAdmin = hash.startsWith('#/admin');
  const isDashboard = hash.startsWith('#/dashboard');

  useEffect(() => {
    document.documentElement.classList.toggle('kiosk', !isAdmin && !isDashboard);
  }, [isAdmin, isDashboard]);

  // A fila do envio online anda sozinha enquanto o app está aberto (totem ou painel).
  useEffect(() => (ready ? startBackgroundSync() : undefined), [ready]);

  if (!ready) return <div className="massa-root" aria-busy="true" />;
  if (isAdmin) {
    return (
      <Suspense fallback={<div className="admin-root p-6">Carregando…</div>}>
        <AdminApp />
      </Suspense>
    );
  }
  if (isDashboard) {
    return (
      <Suspense fallback={<div className="admin-root p-6">Carregando…</div>}>
        <DashboardApp />
      </Suspense>
    );
  }
  return <MassaApp />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <Router />
    </ErrorBoundary>
  );
}
