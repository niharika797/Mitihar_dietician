import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useNavigate } from 'react-router';
import * as Menu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { Bell, LogOut, Moon, Search, Settings, Sun, type LucideIcon } from 'lucide-react';
import { logout } from '../../../lib/authService';
import { useTheme } from '../../hooks/useTheme';
import { Logo } from '../ui/Bowl';
import { CommandPalette } from './CommandPalette';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** How many things wait there. */
  badge?: number;
}

interface ShellProps {
  role: 'doctor' | 'admin';
  userName: string;
  items: NavItem[];
  /** Leave out to show no bell. */
  notifications?: { id: string; text: string; time: string }[];
}

const initials = (name: string) => name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

export function Shell({ role, userName, items, notifications }: ShellProps) {
  const [searching, setSearching] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setSearching(open => !open);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  const signOut = () => { logout(); navigate('/'); };
  const themeLabel = theme === 'dark' ? 'Use light colours' : 'Use dark colours';

  return (
    <div className="shell">
      <header className="topnav">
        <nav className="nav wide" aria-label="Main">
          <Link className="brand" to={`/${role}/overview`}><Logo /><span>Mitihar</span></Link>
          {/* A phone has room for five: the rest are in the account menu. */}
          <ul className={items.length > 5 ? 'long' : undefined}>
            {items.map(({ label, to, icon: Icon, badge }, i) => (
              <li key={to} className={i > 4 ? 'extra' : undefined}>
                <NavLink to={to}>
                  <Icon aria-hidden />{label}
                  {!!badge && <span className="badge">{badge}<span className="sr"> waiting</span></span>}
                </NavLink>
              </li>
            ))}
          </ul>
          <div className="tools">
            <button type="button" className="icon-btn" aria-label="Search" title="Search (Ctrl+K)" onClick={() => setSearching(true)}><Search /></button>
            <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
              {theme === 'dark' ? <Sun /> : <Moon />}
            </button>
            {notifications && (
              <Popover.Root>
                <Popover.Trigger className="icon-btn" aria-label="Notifications" title="Notifications"><Bell /></Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content className="menu notes" align="end" sideOffset={6} collisionPadding={12}>
                    <h2>Notifications</h2>
                    {notifications.length === 0
                      ? <p className="muted">Nothing new. Patients' answers about visits show here.</p>
                      : <ul>{notifications.map(n => <li key={n.id}>{n.text}<span className="muted">{n.time}</span></li>)}</ul>}
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            )}
            <Menu.Root modal={false}>
              <Menu.Trigger className="who" aria-label={`Account, ${userName}`}>
                <span>{userName}</span><span className="av" aria-hidden="true">{initials(userName)}</span>
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content className="menu" align="end" sideOffset={6} collisionPadding={12}>
                  {items.slice(5).map(({ label, to, icon: Icon }) => (
                    <Menu.Item key={to} asChild><Link className="phone" to={to}><Icon aria-hidden />{label}</Link></Menu.Item>
                  ))}
                  <Menu.Item asChild><Link to={`/${role}/settings`}><Settings aria-hidden />Settings</Link></Menu.Item>
                  <Menu.Item onSelect={signOut}><LogOut aria-hidden />Sign out</Menu.Item>
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
          </div>
        </nav>
      </header>
      <main><Outlet /></main>
      <ScrollRestoration />
      <CommandPalette open={searching} onClose={() => setSearching(false)} role={role}
        pages={[...items, { label: 'Settings', to: `/${role}/settings`, icon: Settings }]} />
    </div>
  );
}
