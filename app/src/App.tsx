import { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router';
import { AppProvider } from '@/store/AppContext';
import { VoiceSessionProvider } from '@/store/VoiceSessionContext';
import { RelayProvider } from '@/store/RelayContext';
import { LocalVrmaRegistryProvider } from '@/store/LocalVrmaRegistryContext';
import { CookieConsent } from '@/components/legal/CookieConsent';
import Home from './pages/Home';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';

// Phase 5 — lazy-load the Dashboard + Brain routes.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const BrainView = lazy(() => import('./pages/BrainView'));
const FaceView = lazy(() => import('./pages/FaceView'));
const AvatarShowcase = lazy(() => import('./pages/AvatarShowcase'));
const ModelRouter = lazy(() => import('./pages/ModelRouter'));

function Fallback() {
  return (
    <div
      className="h-screen w-screen flex flex-col items-center justify-center gap-3"
      style={{ backgroundColor: 'var(--void-black)', color: 'var(--steel-silver)' }}
    >
      <div
        className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin"
        style={{ borderColor: 'var(--siren-red)', borderTopColor: 'transparent' }}
      />
      <span className="text-[12px]">Loading…</span>
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
    <AppProvider>
      <VoiceSessionProvider>
        <LocalVrmaRegistryProvider>
          <RelayProvider>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route
                path="/dashboard"
                element={
                  <Suspense fallback={<Fallback />}>
                    <Dashboard />
                  </Suspense>
                }
              />
              <Route
                path="/brain"
                element={
                  <Suspense fallback={<Fallback />}>
                    <BrainView />
                  </Suspense>
                }
              />
              <Route
                path="/face"
                element={
                  <Suspense fallback={<Fallback />}>
                    <FaceView />
                  </Suspense>
                }
              />
              <Route
                path="/avatar-showcase"
                element={
                  <Suspense fallback={<Fallback />}>
                    <AvatarShowcase />
                  </Suspense>
                }
              />
              <Route
                path="/models"
                element={
                  <Suspense fallback={<Fallback />}>
                    <ModelRouter />
                  </Suspense>
                }
              />
            </Routes>
            <CookieConsent />
          </RelayProvider>
        </LocalVrmaRegistryProvider>
      </VoiceSessionProvider>
    </AppProvider>
    </AppErrorBoundary>
  );
}
