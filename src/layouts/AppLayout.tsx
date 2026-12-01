import React from 'react';
import { useLocation } from 'react-router-dom';
import { Sidebar } from '../components/layout/Sidebar';
import { MobileNav } from '../components/layout/MobileNav';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { useTheme } from '../hooks/useTheme';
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
  const { getBackgroundForSection } = useTheme();
  const sectionKey = getSectionFromPath(pathname);
  const bg = getBackgroundForSection(sectionKey);

  return (
    <div className={`app-shell${bg.isDark ? ' bg-dark-surface' : ''}`}>
      <Sidebar />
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
      <MobileNav />
    </div>
  );
}
