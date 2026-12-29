import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom';
import { TrafficProvider } from './context/TrafficContext';
import TrafficAssistant from './components/chat/TrafficAssistant';
import AppNav from './components/layout/AppNav';
import { SEEN_KEY } from './components/layout/AlertBell';
import {
  AlertHistoryPage, AnalyticsPage, ComparePage, DashboardPage, MapPage, PageErrorBoundary, ReportsPage, SettingsPage, pageLoading, prefetchPages,
} from './pages/lazyPages';
import LoginPage from './pages/LoginPage';

function Page({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section key={label} aria-label={label} className="stagger mx-auto max-w-[1320px] px-gutter-md pb-24 pt-24 lg:px-gutter-lg lg:pt-32">
      {children}
    </section>
  );
}

function AppRoutes() {
  const { pathname } = useLocation();
  return (
    // Keyed by address, so a page that is still loading shows the spinner and an error clears on leaving.
    <PageErrorBoundary key={pathname}>
      <Suspense fallback={pageLoading}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/compare" element={<Page label="Compare"><ComparePage /></Page>} />
          <Route path="/analytics" element={<Page label="Analytics"><AnalyticsPage /></Page>} />
          <Route path="/alerts" element={<Page label="Alert history"><AlertHistoryPage /></Page>} />
          <Route path="/reports" element={<Page label="Reports"><ReportsPage /></Page>} />
          <Route path="/settings" element={<Page label="Settings"><SettingsPage /></Page>} />
        </Routes>
      </Suspense>
    </PageErrorBoundary>
  );
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('intelliroads_token'));

  useEffect(() => {
    const handleUnauthorized = () => {
      setToken(null);
    };
    window.addEventListener('intelliroads:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('intelliroads:unauthorized', handleUnauthorized);
  }, []);

  // Fetch the other pages once the browser is idle. On the sign-in screen this readies the dashboard.
  useEffect(() => prefetchPages(), []);

  const handleLogout = () => {
    localStorage.removeItem('intelliroads_token');
    sessionStorage.removeItem(SEEN_KEY);
    setToken(null);
  };

  if (!token) {
    return <LoginPage onLoginSuccess={(newToken) => setToken(newToken)} />;
  }

  return (
    <TrafficProvider>
      <Router>
        <div className="relative h-screen overflow-hidden bg-background font-body text-on-background">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-DEFAULT focus:bg-surface-container focus:px-4 focus:py-2 focus:text-label-lg focus:text-primary"
          >
            Skip to content
          </a>
          <AppNav onLogout={handleLogout} />
          <main id="main-content" className="h-full overflow-y-auto">
            <AppRoutes />
          </main>
          <TrafficAssistant />
        </div>
      </Router>
    </TrafficProvider>
  );
}
