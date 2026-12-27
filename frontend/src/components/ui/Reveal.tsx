import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Slides a section in the first time it is scrolled into view. */
export default function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setSeen(true);
      observer.disconnect();
    });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className={`reveal ${seen ? 'reveal-in' : ''} ${className}`}>
      {children}
    </div>
  );
}
