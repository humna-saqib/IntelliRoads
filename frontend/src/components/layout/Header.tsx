import { useLocation } from 'react-router-dom';
import { Clock, Wifi, WifiOff, RefreshCw, Menu, LogOut } from 'lucide-react';
import { useTraffic } from '../../context/TrafficContext';
import clsx from 'clsx';

const PAGE_TITLES: Record<string, string> = {
  '/':          'Dashboard Overview',
  '/map':       'Traffic Map',
  '/analytics': 'Analytics',
};

function formatSimTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h > 0
    ? `${h}h ${m.toString().padStart(2, '0')}m ${s.toString().padStart(2, '0')}s`
    : `${m.toString().padStart(2, '0')}m ${s.toString().padStart(2, '0')}s`;
}

function formatLastUpdated(ts: number | null): string {
  if (!ts) return 'Never';
  const delta = Math.floor((Date.now() - ts) / 1000);
  if (delta < 5)  return 'Just now';
  if (delta < 60) return `${delta}s ago`;
  return `${Math.floor(delta / 60)}m ago`;
}

interface HeaderProps {
  onMenuClick: () => void;
  onLogout?: () => void;
}

export default function Header({ onMenuClick, onLogout }: HeaderProps) {
  const location   = useLocation();
  const { kpis, isConnected, lastUpdate, connectionStatus, isLoading } = useTraffic();
  const title = PAGE_TITLES[location.pathname] ?? 'IntelliRoads';

  return (
    <header className="bg-surface-container-low/50 backdrop-blur-xl border-b border-on-surface/15 px-gutter-md lg:px-gutter-lg py-gutter-sm z-10 min-w-0">
      <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-gutter-md min-h-[48px]">
        {/* Left: hamburger (mobile) + page title */}
        <div className="flex items-center gap-gutter-sm min-w-0">
          {/* Hamburger button — visible only on mobile/tablet */}
          <button
            onClick={onMenuClick}
            className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-DEFAULT text-on-surface-variant hover:text-on-surface hover:bg-on-surface/10 transition-colors flex-shrink-0"
            aria-label="Open sidebar"
          >
            <Menu size={20} />
          </button>

          <div className="min-w-0">
            <h1 className="font-headline text-headline-md text-on-surface truncate">{title}</h1>
            <p className="font-body text-label-sm text-on-surface-variant hidden sm:block">
              IntelliRoads AI Traffic Control System
            </p>
          </div>
        </div>

        {/* Right: status bar */}
        <div className="flex items-center gap-gutter-sm flex-shrink-0">
          {/* Loading indicator */}
          {isLoading && (
            <RefreshCw size={15} className="text-primary animate-spin" aria-label="Refreshing data" />
          )}

          {/* Simulation time */}
          {kpis && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-DEFAULT bg-surface-container/60 backdrop-blur-md border border-on-surface/15 font-label text-label-sm text-on-surface tabular-nums">
              <Clock size={15} className="text-primary" aria-hidden="true" />
              {formatSimTime(kpis.simulation_time)}
            </span>
          )}

          {/* Last updated — hidden on small screens */}
          <span className="font-body text-label-sm text-on-surface-variant px-1 hidden md:inline">
            Updated {formatLastUpdated(lastUpdate)}
          </span>

          {/* WS status badge */}
          <div
            aria-live="polite"
            aria-label={`Connection status: ${connectionStatus}`}
            className={clsx(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-DEFAULT border font-label text-label-sm',
              connectionStatus === 'connected'
                ? 'bg-primary/15 border-primary/35 text-primary'
                : connectionStatus === 'connecting'
                ? 'bg-status-medium/15 border-status-medium/35 text-status-medium-text'
                : 'bg-status-high/15 border-status-high/35 text-status-high-text',
            )}
          >
            {isConnected ? <Wifi size={15} aria-hidden="true" /> : <WifiOff size={15} aria-hidden="true" />}
            <span className="hidden sm:inline">
              {connectionStatus === 'connected'
                ? 'Live'
                : connectionStatus === 'connecting'
                ? 'Connecting'
                : 'Offline'}
            </span>
          </div>

          {/* Logout Button */}
          {onLogout && (
            <button
              onClick={onLogout}
              title="Log Out"
              aria-label="Logout"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-gutter-md rounded-DEFAULT bg-surface-container/60 backdrop-blur-md border border-on-surface/15 text-status-high-text hover:bg-surface-container-high/70 transition-colors duration-state-change font-label text-label-sm cursor-pointer"
            >
              <LogOut size={15} aria-hidden="true" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
