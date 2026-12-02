import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ToastProvider } from './hooks/useToast';
import { ThemeProvider } from './hooks/useTheme';
import { JournalProvider } from './context/JournalContext';
import { HabitProvider } from './context/HabitContext';
import { AppLayout } from './layouts/AppLayout';
import { AuthPage } from './pages/AuthPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { DashboardPage } from './pages/DashboardPage';
import { JournalPage } from './pages/JournalPage';
import { LettersPage } from './pages/LettersPage';
import { BucketListPage } from './pages/BucketListPage';
import { HabitTrackerPage } from './pages/HabitTrackerPage';
import { TaskConnectPage } from './pages/TaskConnectPage';
import { ActivityPage } from './pages/ActivityPage';
import { SettingsPage } from './pages/SettingsPage';
import { LoadingState } from './components/ui/LoadingState';
import {
  pushNotificationsService,
  sanitizeTaskConnectRoute,
} from './services/pushNotifications.service';

// ─── Auth callback detection helper ─────────────────────────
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

// ─── Protected Route ───────────────────────────────────────
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, isPasswordRecovery } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingState message="Loading StudySpace…" />;
  if (isPasswordRecovery) return <Navigate to="/reset-password" replace />;
  if (!user) {
    // If a Supabase email verification or error redirect landed on '/' (e.g. Site URL fallback),
    // preserve query/hash tokens by forwarding to /auth/callback instead of dropping them.
    if (hasAuthCallbackParams(location.search, location.hash)) {
      return <Navigate to={`/auth/callback${location.search}${location.hash}`} replace />;
    }
    if (location.pathname.startsWith('/task-connect')) {
      pushNotificationsService.savePendingDeepLink(`${location.pathname}${location.search}`);
    }
    return <Navigate to="/auth" replace />;
  }
  return <AppLayout>{children}</AppLayout>;
}

// ─── Public Route (redirect if authed) ────────────────────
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

  // Handle notification tap navigation sent from Service Worker, Web Notification, or Android APK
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

    // Consume any cold-start notification tap from native Android WebView wrapper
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
    <Routes>
      {/* ── Auth routes (public only) ── */}
      <Route path="/auth" element={<PublicRoute><AuthPage /></PublicRoute>} />
      <Route path="/auth/callback" element={<PublicRoute><AuthPage /></PublicRoute>} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      {/* ── Protected app routes ── */}
      <Route path="/" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
      <Route path="/journal" element={<ProtectedRoute><JournalPage /></ProtectedRoute>} />
      <Route path="/letters" element={<ProtectedRoute><LettersPage /></ProtectedRoute>} />
      <Route path="/bucket-list" element={<ProtectedRoute><BucketListPage /></ProtectedRoute>} />
      <Route path="/habits" element={<ProtectedRoute><HabitTrackerPage /></ProtectedRoute>} />
      <Route path="/task-connect" element={<ProtectedRoute><TaskConnectPage /></ProtectedRoute>} />
      <Route path="/activity" element={<ProtectedRoute><ActivityPage /></ProtectedRoute>} />
      <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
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
