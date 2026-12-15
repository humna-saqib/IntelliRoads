import React, { useState } from 'react';
import { loginApi } from '../services/api';
import { Shield, Lock, User, AlertCircle } from 'lucide-react';

interface LoginPageProps {
  onLoginSuccess: (token: string) => void;
}

export default function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await loginApi(username, password);
      localStorage.setItem('intelliroads_token', res.access_token);
      onLoginSuccess(res.access_token);
    } catch (err: any) {
      setError(err.message || 'Authentication failed. Please check credentials.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-background text-on-background flex items-center justify-center p-gutter-md overflow-hidden font-body">
      {/* Full-screen natural satellite terrain background with 20% dim overlay */}
      <div className="fixed inset-0 z-0 pointer-events-none" aria-hidden="true">
        <img
          src="/map-bg.jpg"
          alt=""
          className="w-full h-full object-cover object-center brightness-105 contrast-105"
        />
        <div className="absolute inset-0 bg-background/20" />
      </div>

      <div className="w-full max-w-md relative z-10">
        <div className="bg-surface-container/60 backdrop-blur-xl border border-on-surface/15 glass-card rounded-xl p-gutter-xl">
          {/* Header & Logo */}
          <div className="text-center mb-gutter-lg">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-lg bg-primary/15 border border-primary/40 text-primary mb-4">
              <Shield className="w-7 h-7" aria-hidden="true" />
            </div>
            <h1 className="font-headline text-headline-lg text-on-surface">IntelliRoads Portal</h1>
            <p className="font-body text-body-md text-on-surface-variant mt-1">Adaptive Traffic Control Management</p>
          </div>

          {/* Error Banner */}
          {error && (
            <div
              role="alert"
              className="mb-gutter-md p-gutter-sm bg-status-high/15 border border-status-high/35 rounded-md flex items-start gap-2.5 text-status-high-text text-body-md"
            >
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Login Form */}
          <form onSubmit={handleSubmit} className="space-y-gutter-md">
            <div>
              <label htmlFor="username" className="block font-label text-label-sm uppercase tracking-wider text-on-surface-variant mb-2">
                Username
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-on-surface-variant">
                  <User className="w-4 h-4" aria-hidden="true" />
                </div>
                <input
                  id="username"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter admin username"
                  className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-surface-container-low/80 border border-outline-variant rounded-DEFAULT text-on-surface placeholder-on-surface-variant/60 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary text-body-md transition-colors"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block font-label text-label-sm uppercase tracking-wider text-on-surface-variant mb-2">
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-on-surface-variant">
                  <Lock className="w-4 h-4" aria-hidden="true" />
                </div>
                <input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-surface-container-low/80 border border-outline-variant rounded-DEFAULT text-on-surface placeholder-on-surface-variant/60 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary text-body-md transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[44px] py-2.5 px-gutter-md bg-primary hover:bg-accent-soft text-on-primary font-label text-label-lg rounded-DEFAULT transition-colors duration-state-change disabled:opacity-50 disabled:cursor-not-allowed mt-2 cursor-pointer"
            >
              {isSubmitting ? 'Authenticating...' : 'Sign In to Dashboard'}
            </button>
          </form>

          {/* Footer note */}
          <p className="text-center font-body text-label-sm text-on-surface-variant mt-gutter-lg">
            IntelliRoads Security Gate — Academic FYP Demo
          </p>
        </div>
      </div>
    </div>
  );
}
