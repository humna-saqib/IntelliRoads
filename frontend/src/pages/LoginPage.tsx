import React, { useState } from 'react';
import { loginApi } from '../services/api';
import { AlertTriangle, Loader2 } from 'lucide-react';

const inputClass =
  'h-12 w-full rounded border border-[#6B7488] bg-white px-gutter-md text-[#0B1220] focus:border-[#0A5CE6] focus:outline focus:outline-2 focus:outline-[#0A5CE6]';

const KEY = [
  ['w-4 bg-[#3D8BFF]', 'Priority path for the ambulance'],
  ['w-2 bg-[#2FE38A]', 'Green light on that path'],
  ['w-4 bg-white', 'Simulated vehicles'],
];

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
    // Always a night scene, whatever theme the dashboard uses.
    <div className="relative min-h-screen overflow-hidden bg-[#070B13] font-body text-[#F4F7FC]">
      <picture>
        <source media="(min-width: 900px)" srcSet="/login-night.svg" />
        <img
          src="/login-night-phone.svg"
          alt=""
          className="block aspect-[390/330] max-h-[420px] w-full object-cover min-[900px]:absolute min-[900px]:inset-0 min-[900px]:aspect-auto min-[900px]:h-full min-[900px]:max-h-none"
        />
      </picture>
      {/* Dark fade so the text stays easy to read over the drawing */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(90deg,rgba(7,11,19,.96),rgba(7,11,19,.85)_24%,rgba(7,11,19,0)_44%),linear-gradient(0deg,rgba(7,11,19,.7),rgba(7,11,19,0)_30%),linear-gradient(180deg,rgba(7,11,19,.8),rgba(7,11,19,0)_28%)] min-[900px]:block"
      />

      <div className="relative mx-auto flex max-w-xl flex-col px-gutter-md pb-gutter-xl min-[900px]:grid min-[900px]:min-h-screen min-[900px]:max-w-none min-[900px]:grid-cols-[minmax(0,560px)_1fr_360px] min-[900px]:grid-rows-[auto_1fr_auto] min-[900px]:gap-x-gutter-xl min-[900px]:px-[48px] min-[900px]:py-gutter-xl">
        <p className="absolute left-gutter-md top-gutter-md flex items-center gap-gutter-sm text-headline-md font-bold min-[900px]:static min-[900px]:col-span-3 max-[899px]:-translate-y-[min(84.6vw,420px)]">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          IntelliRoads
        </p>

        <section className="enter mt-gutter-md min-[900px]:mt-0 min-[900px]:col-start-1 min-[900px]:row-start-2 min-[900px]:self-center">
          <h1 className="text-[32px] font-extrabold leading-[1.04] tracking-tight min-[900px]:text-[clamp(40px,4.2vw,56px)]">
            Traffic lights <br className="hidden min-[900px]:block" />that think. <span className="block text-[#3D8BFF]">Ambulances <br className="hidden min-[900px]:block" />go first.</span>
          </h1>
          <p className="mt-gutter-sm max-w-sm text-[#D3DAE8] min-[900px]:mt-gutter-lg">
            An AI controls four junctions in the SUMO simulator. All traffic you see is simulated.
          </p>
        </section>

        <main className="enter enter-2 mt-gutter-lg rounded-md bg-white p-gutter-lg text-[#0B1220] shadow-2xl min-[900px]:col-start-3 min-[900px]:row-start-2 min-[900px]:mt-0 min-[900px]:self-center min-[900px]:p-gutter-xl">
          <h2 className="mb-gutter-lg text-headline-md">Open the dashboard</h2>

          {error && (
            <p role="alert" className="mb-gutter-md flex items-start gap-gutter-sm rounded bg-[#FDECEC] p-gutter-sm text-[#A01818]">
              <AlertTriangle size={20} className="mt-1 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
            <div>
              <label htmlFor="username" className="mb-gutter-sm block font-semibold">
                Username
              </label>
              <input
                id="username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-gutter-sm block font-semibold">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              aria-busy={isSubmitting}
              className="mt-gutter-sm flex min-h-[48px] w-full items-center justify-center gap-gutter-sm rounded bg-[#0A5CE6] font-bold text-white transition duration-200 hover:bg-[#084BBD] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0B1220] disabled:opacity-70"
            >
              {isSubmitting && <Loader2 size={20} className="animate-spin" aria-hidden="true" />}
              {isSubmitting ? 'Signing in' : 'Sign in'}
            </button>
          </form>
        </main>

        <ul className="enter enter-3 mt-gutter-lg flex flex-col gap-gutter-sm text-[#D3DAE8] min-[900px]:col-span-3 min-[900px]:row-start-3 min-[900px]:mt-0 min-[900px]:flex-row min-[900px]:gap-gutter-xl">
          {KEY.map(([mark, text]) => (
            <li key={text} className="flex items-center gap-gutter-sm">
              <span aria-hidden="true" className={`h-2 rounded-full ${mark}`} />
              {text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
