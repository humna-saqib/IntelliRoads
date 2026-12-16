import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Map, BarChart3, FileText, ShieldAlert, Settings2, Zap, X } from 'lucide-react';
import { useTraffic } from '../../context/TrafficContext';
import StatusIndicator from '../ui/StatusIndicator';
import clsx from 'clsx';

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/map', label: 'Traffic Map', icon: Map },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/alerts', label: 'Alert History', icon: ShieldAlert },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/settings', label: 'Settings', icon: Settings2 },
];

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const { connectionStatus, kpis } = useTraffic();

  const statusLabel =
    connectionStatus === 'connected' ? 'Live Feed' :
      connectionStatus === 'connecting' ? 'Connecting…' :
        connectionStatus === 'disconnected' ? 'Offline' :
          'Error';

  const indicatorStatus =
    connectionStatus === 'connected' ? 'online' :
      connectionStatus === 'connecting' ? 'connecting' :
        connectionStatus === 'error' ? 'warning' :
          'offline';

  return (
    <>
      {/* Mobile backdrop overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-background/60 backdrop-blur-sm z-30 lg:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar panel */}
      <aside
        className={clsx(
          'fixed top-0 left-0 h-full z-40 flex flex-col justify-between w-[230px] flex-shrink-0 p-gutter-md',
          'bg-surface-container-low/55 backdrop-blur-xl border-r border-on-surface/15 glass-card',
          'transition-transform duration-300 ease-in-out',
          // Mobile: slide in/out; Desktop: always visible above background
          'lg:relative lg:translate-x-0 lg:z-10',
          isOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex flex-col gap-gutter-lg overflow-y-auto">
          {/* Logo */}
          <div className="flex items-center justify-between px-2 pt-1">
            <div className="flex items-center gap-gutter-sm">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-primary/15 border border-primary/40 text-primary shrink-0">
                <Zap size={20} aria-hidden="true" />
              </span>
              <div>
                <span className="font-headline text-title-md text-on-surface block leading-tight">
                  IntelliRoads
                </span>
                <span className="font-label text-label-sm text-on-surface-variant block">
                  AI TRAFFIC CONTROL
                </span>
              </div>
            </div>
            {/* Close button — mobile only */}
            <button
              onClick={onClose}
              className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-DEFAULT text-on-surface-variant hover:text-on-surface hover:bg-on-surface/10 transition-colors"
              aria-label="Close sidebar"
            >
              <X size={18} />
            </button>
          </div>

          {/* Navigation */}
          <nav aria-label="Sidebar navigation" className="flex flex-col gap-1">
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                onClick={onClose}
                className={({ isActive }) =>
                  clsx(
                    'flex items-center justify-between min-h-[44px] px-gutter-md rounded-md font-label text-label-lg transition-colors duration-state-change',
                    isActive
                      ? 'bg-primary/15 border border-primary/35 text-primary'
                      : 'border border-transparent text-on-surface-variant hover:bg-on-surface/10 hover:text-on-surface',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-gutter-sm">
                      <Icon size={18} aria-hidden="true" />
                      {label}
                    </span>
                    {isActive && (
                      <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" aria-hidden="true" />
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Bottom Live Stats & Connection status */}
        <div className="flex flex-col gap-gutter-md pt-gutter-md">
          {kpis && (
            <div className="bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card rounded-md p-gutter-md">
              <span className="font-label text-label-sm text-on-surface-variant uppercase tracking-wider block mb-2">
                LIVE STATS
              </span>
              <div className="grid grid-cols-2 gap-gutter-sm">
                <div>
                  <span className="font-headline text-headline-md text-on-surface tabular-nums block">
                    {kpis.total_vehicles}
                  </span>
                  <span className="font-body text-label-sm text-on-surface-variant">Vehicles</span>
                </div>
                <div>
                  <span className="font-headline text-headline-md text-status-medium-text tabular-nums block">
                    {kpis.active_alerts}
                  </span>
                  <span className="font-body text-label-sm text-on-surface-variant">Alerts</span>
                </div>
              </div>
            </div>
          )}

          <div className="px-1 flex flex-col gap-0.5">
            <StatusIndicator status={indicatorStatus} label={statusLabel} size="sm" />
            <span className="font-body text-label-sm text-on-surface-variant pl-5">
              {connectionStatus === 'connected' ? 'WebSocket active' : 'Polling REST API'}
            </span>
            {kpis && (
              <span
                className={clsx(
                  'font-label text-label-sm pl-5 mt-0.5',
                  kpis.data_source === 'LIVE' ? 'text-primary' : 'text-status-medium-text',
                )}
                title={
                  kpis.data_source === 'LIVE'
                    ? 'Data is coming from a connected SUMO/TraCI simulation.'
                    : 'SUMO is not connected — showing synthetic mock data.'
                }
              >
                {kpis.data_source === 'LIVE' ? '• LIVE SUMO DATA' : '• MOCK DATA'}
              </span>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
