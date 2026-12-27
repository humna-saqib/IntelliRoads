import React, { useEffect, useState } from 'react';
import Scene from '../components/map/Scene';
import { loginApi } from '../services/api';
import PageHeader from '../components/ui/PageHeader';
import StateMessage from '../components/ui/StateMessage';
import { field, primaryButton } from '../components/ui/buttons';
import { Loader2, LogIn } from 'lucide-react';

interface LoginPageProps {
  onLoginSuccess: (token: string) => void;
}

export default function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  useEffect(() => {
    const measure = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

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
    <div className="relative min-h-screen text-on-background flex items-center justify-center p-gutter-md overflow-hidden font-body">
      {/* Decorative road grid behind the glass panel */}
      <div className="pointer-events-none fixed inset-0" aria-hidden="true">
        {size.width > 0 && (
          <svg width={size.width} height={size.height}>
            <Scene view={{ ...size, scale: 1.1, cx: size.width / 2, cy: size.height / 2, tilt: 38, tx: 0, ty: 0 }} />
          </svg>
        )}
      </div>

      <main className="glass relative z-10 w-full max-w-md rounded-2xl p-gutter-lg sm:p-gutter-xl">
        <PageHeader title="IntelliRoads" note="Adaptive traffic control" />

        {error && <StateMessage kind="error">{error}</StateMessage>}

        <form onSubmit={handleSubmit} className="mt-gutter-xl flex flex-col gap-gutter-md">
          <div>
            <label htmlFor="username" className="mb-gutter-sm block text-label-sm text-on-surface-variant">
              Username
            </label>
            <input
              id="username"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter admin username"
              className={field}
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-gutter-sm block text-label-sm text-on-surface-variant">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter admin password"
              className={field}
            />
          </div>

          <button type="submit" disabled={isSubmitting} aria-busy={isSubmitting} className={`${primaryButton} mt-gutter-sm w-full`}>
            {isSubmitting ? (
              <Loader2 size={20} className="animate-spin" aria-hidden="true" />
            ) : (
              <LogIn size={20} aria-hidden="true" />
            )}
            {isSubmitting ? 'Signing in' : 'Sign in'}
          </button>
        </form>

        <p className="mt-gutter-lg text-center text-label-sm text-on-surface-variant">Academic FYP demo</p>
      </main>
    </div>
  );
}
