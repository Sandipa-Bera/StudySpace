import { NavLink } from 'react-router-dom';
import { Home, BookMarked, Mail, CalendarHeart, CalendarCheck2, Palette, Video, Users, Settings } from 'lucide-react';
import { prefetchRoute } from '../../utils/routePrefetch';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/journal', label: 'Journal', icon: BookMarked },
  { to: '/letters', label: 'Letters', icon: Mail },
  { to: '/bucket-list', label: 'Bucket', icon: CalendarHeart },
  { to: '/habits', label: 'Habits', icon: CalendarCheck2 },
  { to: '/days-in-colours', label: 'Colours', icon: Palette },
  { to: '/video-diary', label: 'Videos', icon: Video },
  { to: '/task-connect', label: 'Connect', icon: Users },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function MobileNav({ taskConnectUnreadCount = 0 }: { taskConnectUnreadCount?: number }) {
  return (
    <nav className="mobile-nav" aria-label="Mobile navigation">
      <div className="mobile-nav-items">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}
            onTouchStart={() => prefetchRoute(to)}
            onMouseEnter={() => prefetchRoute(to)}
          >
            <span className="tc-mobile-icon-wrap">
              <Icon />
              {to === '/task-connect' && taskConnectUnreadCount > 0 && (
                <span className="tc-mobile-badge">
                  {taskConnectUnreadCount > 9 ? '9+' : taskConnectUnreadCount}
                </span>
              )}
            </span>
            <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
