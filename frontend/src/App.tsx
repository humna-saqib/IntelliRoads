import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { TrafficProvider } from './context/TrafficContext';
import AppNav from './components/layout/AppNav';
import DashboardPage from './pages/DashboardPage';
import MapPage from './pages/MapPage';
import AnalyticsPage from './pages/AnalyticsPage';
import ReportsPage from './pages/ReportsPage';
import AlertHistoryPage from './pages/AlertHistoryPage';
import SettingsPage from './pages/SettingsPage';
import LoginPage from './pages/LoginPage';

function Page({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section key={label} aria-label={label} className="stagger mx-auto max-w-[1320px] px-gutter-md pb-24 pt-24 lg:px-gutter-lg lg:pb-gutter-xl lg:pt-28">
      {children}
    </section>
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

  const handleLogout = () => {
    localStorage.removeItem('intelliroads_token');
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
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/map" element={<MapPage />} />
              <Route path="/analytics" element={<Page label="Analytics"><AnalyticsPage /></Page>} />
              <Route path="/alerts" element={<Page label="Alert history"><AlertHistoryPage /></Page>} />
              <Route path="/reports" element={<Page label="Reports"><ReportsPage /></Page>} />
              <Route path="/settings" element={<Page label="Settings"><SettingsPage /></Page>} />
            </Routes>
          </main>
        </div>
      </Router>
    </TrafficProvider>
  );
}
