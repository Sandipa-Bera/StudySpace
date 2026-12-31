import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Sidebar } from '../components/layout/Sidebar';
import { MobileNav } from '../components/layout/MobileNav';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { supabase } from '../lib/supabase';
import { taskConnectService } from '../services/taskConnect.service';
import type { AppSectionKey } from '../themes/backgrounds';

interface AppLayoutProps {
  children: React.ReactNode;
}

function getSectionFromPath(pathname: string): AppSectionKey {
  if (pathname === '/') return 'home';
  if (pathname.startsWith('/journal')) return 'journal';
  if (pathname.startsWith('/letters')) return 'letters';
  if (pathname.startsWith('/bucket-list')) return 'bucket';
  return 'global';
}

export function AppLayout({ children }: AppLayoutProps) {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { getBackgroundForSection } = useTheme();
  const sectionKey = getSectionFromPath(pathname);
  const bg = getBackgroundForSection(sectionKey);
  const [unreadMsgCount, setUnreadMsgCount] = useState(0);

  const refreshUnread = useCallback(async () => {
    if (!user?.id) {
      setUnreadMsgCount(0);
      return;
    }
    const count = await taskConnectService.getTotalUnreadMessagesCount(user.id);
    setUnreadMsgCount(count);
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        refreshUnread();
      }, 350);
    };

    refreshUnread();

    const channel = supabase
      .channel(`tc_global_unread_${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tc_messages' },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tc_conversations' },
        scheduleRefresh
      )
      .subscribe();

    const onResume = () => {
      if (document.visibilityState === 'visible') refreshUnread();
    };
    window.addEventListener('online', refreshUnread);
    document.addEventListener('visibilitychange', onResume);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener('online', refreshUnread);
      document.removeEventListener('visibilitychange', onResume);
      supabase.removeChannel(channel);
    };
  }, [user?.id, refreshUnread]);

  return (
    <div className={`app-shell${bg.isDark ? ' bg-dark-surface' : ''}`}>
      <Sidebar taskConnectUnreadCount={unreadMsgCount} />
      <main
        className={`main-content${bg.isDark ? ' dark-canvas' : ''}`}
        style={{
          background: bg.backgroundStyle,
          backgroundSize: bg.backgroundSize || 'auto',
          backgroundAttachment: 'local',
        }}
      >
        <ErrorBoundary>{children}</ErrorBoundary>
      </main>
      <MobileNav taskConnectUnreadCount={unreadMsgCount} />
    </div>
  );
}
