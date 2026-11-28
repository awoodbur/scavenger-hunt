import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { isConfigured } from './lib/supabase';
import { Spinner } from './components/ui';
import HomePage from './pages/HomePage';
import JoinPage from './pages/play/JoinPage';
import PlayPage from './pages/play/PlayPage';
import TeamLinkPage from './pages/play/TeamLinkPage';

const LoginPage = lazy(() => import('./pages/host/LoginPage'));
const HostLayout = lazy(() => import('./pages/host/HostLayout'));
const DashboardPage = lazy(() => import('./pages/host/DashboardPage'));
const EditorPage = lazy(() => import('./pages/host/EditorPage'));
const PrintPage = lazy(() => import('./pages/host/PrintPage'));
const LaunchPage = lazy(() => import('./pages/host/LaunchPage'));
const LiveSessionPage = lazy(() => import('./pages/host/LiveSessionPage'));
const HistoryPage = lazy(() => import('./pages/host/HistoryPage'));

function Loading() {
  return (
    <div className="grid min-h-dvh place-items-center text-ink-soft">
      <Spinner className="size-6" />
    </div>
  );
}

function RequireHost({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!session) return <Navigate to="/host/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function NotConfigured() {
  return (
    <main className="night-world grid place-items-center p-6">
      <div className="max-w-md rounded-3xl bg-night-soft/80 p-8 ring-1 ring-white/10">
        <h1 className="font-display text-3xl font-bold">Connect Supabase to begin</h1>
        <p className="mt-3 text-white/80">
          Copy <code className="text-lantern">.env.example</code> to <code className="text-lantern">.env.local</code>, add your
          project URL and anon key, then restart the dev server. The README walks through it.
        </p>
      </div>
    </main>
  );
}

export default function App() {
  if (!isConfigured) return <NotConfigured />;
  return (
    <AuthProvider>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/join" element={<JoinPage />} />
          <Route path="/join/:code" element={<JoinPage />} />
          <Route path="/play" element={<PlayPage />} />
          <Route path="/t" element={<TeamLinkPage />} />
          <Route path="/host/login" element={<LoginPage />} />
          <Route path="/host/hunts/:huntId/print" element={<RequireHost><PrintPage /></RequireHost>} />
          <Route element={<RequireHost><HostLayout /></RequireHost>}>
            <Route path="/host" element={<DashboardPage />} />
            <Route path="/host/hunts/:huntId" element={<EditorPage />} />
            <Route path="/host/hunts/:huntId/launch" element={<LaunchPage />} />
            <Route path="/host/sessions" element={<HistoryPage />} />
            <Route path="/host/sessions/:sessionId" element={<LiveSessionPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AuthProvider>
  );
}
