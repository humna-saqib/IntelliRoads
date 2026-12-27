import { useEffect, useState } from 'react';

export function useTheme() {
  const [night, setNight] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', night);
    try {
      localStorage.setItem('intelliroads_theme', night ? 'night' : 'day');
    } catch {
      /* storage blocked: the choice lasts for this visit only */
    }
  }, [night]);
  return { night, toggle: () => setNight((n) => !n) };
}
