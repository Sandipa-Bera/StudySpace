const prefetchedRoutes = new Set<string>();

export const routeLoaders = {
  auth: () => import('../pages/AuthPage').then((m) => ({ default: m.AuthPage })),
  resetPassword: () =>
    import('../pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
  dashboard: () => import('../pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
  journal: () => import('../pages/JournalPage').then((m) => ({ default: m.JournalPage })),
  letters: () => import('../pages/LettersPage').then((m) => ({ default: m.LettersPage })),
  daysInColours: () =>
    import('../pages/DaysInColoursPage').then((m) => ({ default: m.DaysInColoursPage })),
  videoJournal: () =>
    import('../pages/VideoJournalPage').then((m) => ({ default: m.VideoJournalPage })),
  taskConnect: () => import('../pages/TaskConnectPage').then((m) => ({ default: m.TaskConnectPage })),
  activity: () => import('../pages/ActivityPage').then((m) => ({ default: m.ActivityPage })),
  settings: () => import('../pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
};

const PATH_TO_LOADER_KEY: Record<string, keyof typeof routeLoaders> = {
  '/': 'dashboard',
  '/journal': 'journal',
  '/letters': 'letters',
  '/days-in-colours': 'daysInColours',
  '/video-journal': 'videoJournal',
  '/task-connect': 'taskConnect',
  '/activity': 'activity',
  '/settings': 'settings',
};

export function prefetchRoute(path: string): void {
  const key = PATH_TO_LOADER_KEY[path];
  if (!key || prefetchedRoutes.has(key)) return;
  prefetchedRoutes.add(key);
  routeLoaders[key]().catch(() => {
    prefetchedRoutes.delete(key);
  });
}
