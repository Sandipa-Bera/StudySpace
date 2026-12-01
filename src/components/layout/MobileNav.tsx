import { NavLink } from 'react-router-dom';
import { Home, BookMarked, Mail, CalendarHeart, Users, Settings } from 'lucide-react';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/journal', label: 'Journal', icon: BookMarked },
  { to: '/letters', label: 'Letters', icon: Mail },
  { to: '/bucket-list', label: 'Bucket', icon: CalendarHeart },
  { to: '/task-connect', label: 'Connect', icon: Users },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function MobileNav() {
  return (
    <nav className="mobile-nav" aria-label="Mobile navigation">
      <div className="mobile-nav-items">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}
          >
            <Icon />
            <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
