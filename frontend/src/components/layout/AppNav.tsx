import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BarChart3, FileText, LayoutDashboard, LogOut, Map, Menu, Moon, RefreshCw, Settings2, ShieldAlert, Sun, X,
} from 'lucide-react';
import clsx from 'clsx';
import { useTraffic } from '../../context/TrafficContext';
import { useTheme } from '../../hooks/useTheme';

const PAGES = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/map', label: 'Map', icon: Map },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/alerts', label: 'Alerts', icon: ShieldAlert },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/settings', label: 'Settings', icon: Settings2 },
];
const PHONE_TABS = ['/', '/map', '/alerts', '/reports'];

const formatSimTime = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
  const s = Math.floor(seconds % 60).toString().padStart(2, '0');
  return h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
};

const iconButton = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-on-surface/10';

export default function AppNav({ onLogout }: { onLogout: () => void }) {
  const { kpis, connectionStatus, isLoading, lastUpdate } = useTraffic();
  const { night, toggle } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMenuOpen(false), [pathname]);

  const live = connectionStatus === 'connected';
  const state = live ? 'Live' : connectionStatus === 'connecting' ? 'Connecting' : 'Offline';
  const mock = kpis?.data_source === 'MOCK';
  const age = lastUpdate ? Math.floor((Date.now() - lastUpdate) / 1000) : null;
  const themeLabel = night ? 'Switch to day' : 'Switch to night';

  return (
    <>
      <header className="glass !absolute inset-x-gutter-sm top-gutter-sm z-30 flex h-16 items-center gap-gutter-sm rounded-full px-gutter-md lg:inset-x-gutter-md lg:top-gutter-md lg:px-gutter-lg">
        <span className="flex items-center gap-gutter-sm text-headline-md lg:mr-gutter-md">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          IntelliRoads
        </span>
        <nav aria-label="Main" className="hidden gap-gutter-xs lg:flex">
          {PAGES.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                clsx('rounded-full px-gutter-md py-gutter-sm text-body-md', isActive ? 'bg-primary font-semibold text-on-primary' : 'hover:bg-on-surface/10')
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="flex-1" />
        {isLoading && <RefreshCw size={20} className="animate-spin text-primary" aria-label="Loading data" />}
        {mock && (
          <span className="rounded-full border border-status-medium/60 px-gutter-sm text-label-sm font-bold text-status-medium-text" title="SUMO is not connected. These numbers are made up sample data.">
            Sample data
          </span>
        )}
        {kpis && (
          <span className="hidden text-label-sm tabular-nums text-on-surface-variant sm:inline lg:hidden xl:inline">
            Sim {formatSimTime(kpis.simulation_time)}
          </span>
        )}
        <span
          aria-live="polite"
          title={age === null ? 'No data yet' : `Updated ${age < 5 ? 'just now' : `${age}s ago`}`}
          className="flex items-center gap-gutter-sm text-label-lg"
        >
          <span className={clsx('h-3 w-3 rounded-full', live ? 'bg-status-low' : connectionStatus === 'connecting' ? 'bg-status-medium' : 'bg-status-high')} />
          {state}
        </span>
        <button type="button" onClick={toggle} aria-label={themeLabel} title={themeLabel} className={clsx(iconButton, 'hidden lg:inline-flex')}>
          {night ? <Sun size={20} /> : <Moon size={20} />}
        </button>
        <button type="button" onClick={onLogout} aria-label="Log out" title="Log out" className={clsx(iconButton, 'hidden lg:inline-flex')}>
          <LogOut size={20} />
        </button>
      </header>

      {menuOpen && (
        <div className="enter glass !fixed inset-x-gutter-sm bottom-24 z-40 rounded-xl p-gutter-sm lg:!hidden">
          {PAGES.filter((p) => !PHONE_TABS.includes(p.to)).map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className="flex min-h-[48px] items-center gap-gutter-md rounded-md px-gutter-md text-label-lg">
              <Icon size={20} aria-hidden="true" /> {label}
            </NavLink>
          ))}
          <p className="px-gutter-md py-gutter-sm text-label-sm text-on-surface-variant">
            {kpis ? `Sim time ${formatSimTime(kpis.simulation_time)}. ` : ''}
            {age === null ? 'No data yet.' : `Updated ${age < 5 ? 'just now' : `${age}s ago`}.`}
          </p>
          <button type="button" onClick={toggle} className="flex min-h-[48px] w-full items-center gap-gutter-md px-gutter-md text-label-lg">
            {night ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />} {themeLabel}
          </button>
          <button type="button" onClick={onLogout} className="flex min-h-[48px] w-full items-center gap-gutter-md px-gutter-md text-label-lg">
            <LogOut size={20} aria-hidden="true" /> Log out
          </button>
        </div>
      )}

      <nav aria-label="Phone" className="glass !fixed inset-x-gutter-sm bottom-gutter-sm z-40 flex h-16 items-center justify-around rounded-full lg:!hidden">
        {PAGES.filter((p) => PHONE_TABS.includes(p.to)).map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) => clsx('flex min-h-[44px] min-w-[56px] flex-col items-center justify-center text-label-sm', isActive ? 'font-bold text-primary' : 'text-on-surface-variant')}
          >
            <Icon size={20} aria-hidden="true" />
            {label}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          className="flex min-h-[44px] min-w-[56px] flex-col items-center justify-center text-label-sm text-on-surface-variant"
        >
          {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          More
        </button>
      </nav>
    </>
  );
}
