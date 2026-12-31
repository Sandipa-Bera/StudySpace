import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ThemeProvider } from './hooks/useTheme';
import { ToastProvider } from './hooks/useToast';
import { JournalProvider } from './context/JournalContext';
import { HabitProvider } from './context/HabitContext';
import { LoadingState } from './components/ui/LoadingState';
import { AppLayout } from './layouts/AppLayout';
import {
  pushNotificationsService,
  sanitizeTaskConnectRoute,
} from './services/pushNotifications.service';
import { routeLoaders } from './utils/routePrefetch';

const AuthPage = lazy(routeLoaders.auth);
const ResetPasswordPage = lazy(routeLoaders.resetPassword);
const DashboardPage = lazy(routeLoaders.dashboard);
const JournalPage = lazy(routeLoaders.journal);
const LettersPage = lazy(routeLoaders.letters);
const BucketListPage = lazy(routeLoaders.bucketList);
const HabitTrackerPage = lazy(routeLoaders.habits);
const DaysInColoursPage = lazy(routeLoaders.daysInColours);
const VideoDiaryPage = lazy(routeLoaders.videoDiary);
const TaskConnectPage = lazy(routeLoaders.taskConnect);
const ActivityPage = lazy(routeLoaders.activity);
const SettingsPage = lazy(routeLoaders.settings);

function hasAuthCallbackParams(search: string, hash: string): boolean {
  const s = new URLSearchParams(search);
  const h = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  return Boolean(
    s.get('code') ||
      s.get('token_hash') ||
      s.get('error') ||
      s.get('error_description') ||
      h.get('access_token') ||
      h.get('error') ||
      h.get('error_description')
  );
}

/**
 * Persistent protected shell: keeps AppLayout, Sidebar, MobileNav, and global Realtime
 * badge subscription mounted across route transitions while lazy-loading pages inside.
 */
function ProtectedLayout() {
  const { user, loading, isPasswordRecovery } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingState message="Loading StudySpace…" />;
  if (isPasswordRecovery) return <Navigate to="/reset-password" replace />;
  if (!user) {
    if (hasAuthCallbackParams(location.search, location.hash)) {
      return <Navigate to={`/auth/callback${location.search}${location.hash}`} replace />;
    }
    if (location.pathname.startsWith('/task-connect')) {
      pushNotificationsService.savePendingDeepLink(`${location.pathname}${location.search}`);
    }
    return <Navigate to="/auth" replace />;
  }

  return (
    <AppLayout>
      <Suspense fallback={<LoadingState message="Opening section…" />}>
        <Outlet />
      </Suspense>
    </AppLayout>
  );
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, isPasswordRecovery } = useAuth();
  if (loading) return <LoadingState message="Loading StudySpace…" />;
  if (isPasswordRecovery) return <Navigate to="/reset-password" replace />;
  if (user) {
    const pendingRoute = pushNotificationsService.consumePendingDeepLink();
    return <Navigate to={pendingRoute || '/'} replace />;
  }
  return <>{children}</>;
}

function AppRoutes() {
  const navigate = useNavigate();
  const { user } = useAuth();

  useEffect(() => {
    const routeOrSave = (rawRoute: string) => {
      const safe = sanitizeTaskConnectRoute(rawRoute);
      if (!safe) return;
      if (!user) {
        pushNotificationsService.savePendingDeepLink(safe);
        navigate('/auth', { replace: true });
      } else {
        navigate(safe, { replace: true });
      }
    };

    if (user) {
      const coldStartRoute = pushNotificationsService.consumePendingDeepLink();
      if (coldStartRoute) {
        navigate(coldStartRoute);
      }
    }

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'TC_NAVIGATE' && typeof event.data.route === 'string') {
        routeOrSave(event.data.route);
      }
    };

    const onCustomNavigate = (event: Event) => {
      const detail = (event as CustomEvent<{ route?: string }>).detail;
      if (detail?.route) routeOrSave(detail.route);
    };

    window.__onAndroidNotificationTap = (rawRoute: string) => {
      routeOrSave(rawRoute);
    };

    navigator.serviceWorker?.addEventListener('message', onSwMessage);
    window.addEventListener('tc:navigate', onCustomNavigate);
    return () => {
      delete window.__onAndroidNotificationTap;
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
      window.removeEventListener('tc:navigate', onCustomNavigate);
    };
  }, [navigate, user]);

  return (
    <Suspense fallback={<LoadingState message="Loading StudySpace…" />}>
      <Routes>
        {/* ── Auth routes (public only) ── */}
        <Route path="/auth" element={<PublicRoute><AuthPage /></PublicRoute>} />
        <Route path="/auth/callback" element={<PublicRoute><AuthPage /></PublicRoute>} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        {/* ── Protected app routes (persistent layout shell) ── */}
        <Route element={<ProtectedLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/journal" element={<JournalPage />} />
          <Route path="/letters" element={<LettersPage />} />
          <Route path="/bucket-list" element={<BucketListPage />} />
          <Route path="/habits" element={<HabitTrackerPage />} />
          <Route path="/days-in-colours" element={<DaysInColoursPage />} />
          <Route path="/video-diary" element={<VideoDiaryPage />} />
          <Route path="/task-connect" element={<TaskConnectPage />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>

        {/* ── Fallback ── */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <JournalProvider>
              <HabitProvider>
                <AppRoutes />
              </HabitProvider>
            </JournalProvider>
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
