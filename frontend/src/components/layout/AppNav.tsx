import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BarChart3, FileText, LayoutDashboard, LogOut, Map, Menu, Moon, RefreshCw, Scale, Settings2, ShieldAlert, Sun, X,
} from 'lucide-react';
import clsx from 'clsx';
import { useTraffic } from '../../context/TrafficContext';
import { useTheme } from '../../hooks/useTheme';
import AlertBell from './AlertBell';

const PAGES = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/map', label: 'Map', icon: Map },
  { to: '/compare', label: 'Compare', icon: Scale },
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

const iconButton = 'ghost inline-flex h-12 w-12 shrink-0 items-center justify-center';
const menuItem = 'ghost flex min-h-[48px] w-full items-center gap-gutter-md px-gutter-md text-label-lg';
const tab = 'nav-link flex h-14 min-w-[44px] flex-col items-center justify-center rounded text-label-sm max-[359px]:text-[12px]';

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
      <header className="glass !absolute inset-x-gutter-sm top-gutter-sm z-30 flex h-16 items-center gap-gutter-sm rounded-lg px-gutter-md lg:inset-x-gutter-md lg:top-gutter-md lg:pl-gutter-lg">
        <span className="flex items-center gap-gutter-sm text-[20px] font-semibold leading-7 lg:mr-gutter-md">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          <span className={clsx('lg:max-xl:sr-only', mock ? 'max-sm:sr-only' : 'max-[379px]:sr-only')}>IntelliRoads</span>
        </span>
        <nav aria-label="Main" className="hidden gap-gutter-xs lg:flex">
          {PAGES.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              data-label={label}
              className="nav-link flex h-12 flex-col justify-center rounded px-gutter-sm text-body-md after:!inset-x-2 xl:px-gutter-md xl:after:!inset-x-4"
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <AlertBell onOpen={() => setMenuOpen(false)}>
          {isLoading && <RefreshCw size={20} className="animate-spin text-primary" aria-label="Loading data" />}
          {mock && (
            <span className="rounded border border-status-medium/60 px-gutter-sm text-label-sm font-bold text-status-medium-text" title="SUMO is not connected. These numbers are made up sample data.">
              Sample data
            </span>
          )}
          {kpis && (
            <span className="hidden tabular-nums text-on-surface-variant sm:inline lg:hidden xl:inline">
              Sim {formatSimTime(kpis.simulation_time)}
            </span>
          )}
          <span
            aria-live="polite"
            title={age === null ? 'No data yet' : `Updated ${age < 5 ? 'just now' : `${age}s ago`}`}
            className="mx-gutter-sm flex items-center gap-gutter-sm text-label-lg"
          >
            <span className={clsx('h-3 w-3 rounded-full', live ? 'bg-status-low' : connectionStatus === 'connecting' ? 'bg-status-medium' : 'bg-status-high')} />
            {state}
          </span>
        </AlertBell>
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
            <NavLink key={to} to={to} className={menuItem}>
              <Icon size={20} aria-hidden="true" /> {label}
            </NavLink>
          ))}
          <p className="px-gutter-md py-gutter-sm text-on-surface-variant">
            {kpis ? `Sim time ${formatSimTime(kpis.simulation_time)}. ` : ''}
            {age === null ? 'No data yet.' : `Updated ${age < 5 ? 'just now' : `${age}s ago`}.`}
          </p>
          <button type="button" onClick={toggle} className={menuItem}>
            {night ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />} {themeLabel}
          </button>
          <button type="button" onClick={onLogout} className={menuItem}>
            <LogOut size={20} aria-hidden="true" /> Log out
          </button>
        </div>
      )}

      <nav aria-label="Phone" className="glass !fixed bottom-gutter-sm left-gutter-sm right-[72px] max-[359px]:right-[64px] z-40 flex h-16 items-center justify-around rounded-lg lg:!hidden">
        {PAGES.filter((p) => PHONE_TABS.includes(p.to)).map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={tab}
          >
            <Icon size={20} aria-hidden="true" />
            {label}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          className={tab}
        >
          {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          More
        </button>
      </nav>
    </>
  );
}
