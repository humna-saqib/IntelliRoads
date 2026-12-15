import React, { useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { TrafficProvider } from './context/TrafficContext';
import Sidebar from './components/layout/Sidebar';
import Header from './components/layout/Header';
import DashboardPage from './pages/DashboardPage';
import MapPage from './pages/MapPage';
import AnalyticsPage from './pages/AnalyticsPage';
import ReportsPage from './pages/ReportsPage';
import AlertHistoryPage from './pages/AlertHistoryPage';
import SettingsPage from './pages/SettingsPage';
import LoginPage from './pages/LoginPage';

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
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
        <div className="relative flex h-screen bg-background text-on-background overflow-hidden font-body">
          {/* Full-screen natural satellite terrain background with subtle 20% dim overlay */}
          <div className="fixed inset-0 z-0 pointer-events-none" aria-hidden="true">
            <img
              src="/map-bg.jpg"
              alt=""
              className="w-full h-full object-cover object-center brightness-105 contrast-105"
            />
            <div className="absolute inset-0 bg-background/20" />
          </div>

          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-DEFAULT focus:bg-surface-container focus:px-4 focus:py-2 focus:text-label-lg focus:text-primary focus:border focus:border-primary/40"
          >
            Skip to content
          </a>

          {/* Sidebar Navigation */}
          <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

          {/* Main Panel */}
          <div className="relative z-10 flex flex-col flex-1 min-w-0 overflow-hidden">
            {/* Header / Control Bar */}
            <Header onMenuClick={() => setSidebarOpen(true)} onLogout={handleLogout} />

            {/* Scrollable Page Body */}
            <main id="main-content" className="flex-1 overflow-y-auto p-gutter-md lg:p-gutter-lg relative">
              <div className="max-w-[1320px] mx-auto relative z-10">
                <Routes>
                  <Route path="/" element={<DashboardPage />} />
                  <Route path="/map" element={<MapPage />} />
                  <Route path="/analytics" element={<AnalyticsPage />} />
                  <Route path="/alerts" element={<AlertHistoryPage />} />
                  <Route path="/reports" element={<ReportsPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                </Routes>
              </div>
            </main>
          </div>
        </div>
      </Router>
    </TrafficProvider>
  );
}
