import { Component, lazy, useState, type ComponentType, type ReactNode } from 'react';
import LoadingSpinner from '../components/ui/LoadingSpinner';
import { primaryButton } from '../components/ui/buttons';

// Each page is its own file, fetched when first needed or ahead of time by prefetchPages().
function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  let Loaded: ComponentType | undefined;
  const preload = () => load().then((m) => { Loaded = m.default; return m; });
  const Lazy = lazy(preload);
  function Page() {
    // Chosen once per visit: a page that is already here renders at once, with no spinner.
    const [Chosen] = useState<ComponentType>(() => Loaded ?? Lazy);
    return <Chosen />;
  }
  return Object.assign(Page, { preload });
}

export const DashboardPage = lazyPage(() => import('./DashboardPage'));
export const MapPage = lazyPage(() => import('./MapPage'));
export const ComparePage = lazyPage(() => import('./ComparePage'));
export const AnalyticsPage = lazyPage(() => import('./AnalyticsPage'));
export const AlertHistoryPage = lazyPage(() => import('./AlertHistoryPage'));
export const ReportsPage = lazyPage(() => import('./ReportsPage'));
export const SettingsPage = lazyPage(() => import('./SettingsPage'));

const PAGES = [DashboardPage, MapPage, ComparePage, AnalyticsPage, AlertHistoryPage, ReportsPage, SettingsPage];

export function prefetchPages() {
  const run = () => PAGES.forEach((p) => p.preload().catch(() => {}));
  // Waits for the first screen to finish loading, so prefetching never competes with it.
  const whenIdle = () => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 1500);
  };
  if (document.readyState === 'complete') whenIdle();
  else window.addEventListener('load', whenIdle, { once: true });
}

export const pageLoading = (
  <div role="status" aria-label="Loading page" className="flex h-full items-center justify-center">
    <LoadingSpinner />
  </div>
);

// A page file can be gone after a site update. Reloading picks up the new one.
export class PageErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    const last = Number(sessionStorage.getItem('intelliroads_reload') || 0);
    if (/dynamically imported module|module script|preload CSS/i.test(error.message) && Date.now() - last > 60_000) {
      sessionStorage.setItem('intelliroads_reload', String(Date.now()));
      window.location.reload();
    }
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-gutter-md">
        <p>This page could not be loaded.</p>
        <button type="button" className={primaryButton} onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
