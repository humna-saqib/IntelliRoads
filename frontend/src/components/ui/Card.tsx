import React from 'react';
import clsx from 'clsx';

interface CardProps {
  title?:     string;
  subtitle?:  string;
  children:   React.ReactNode;
  className?: string;
  icon?:      React.ReactNode;
  gradient?:  boolean;
  action?:    React.ReactNode;
}

export default function Card({ title, subtitle, children, className, icon, gradient: _gradient = false, action }: CardProps) {
  return (
    <div
      className={clsx(
        'relative bg-surface-container/50 backdrop-blur-xl border border-on-surface/15 glass-card rounded-lg transition-colors duration-state-change',
        className,
      )}
    >
      {(title || icon || action) && (
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm px-gutter-lg pt-gutter-lg pb-gutter-sm">
          <div className="flex items-center gap-gutter-sm min-w-0">
            {icon && (
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-DEFAULT bg-primary-container/60 border border-primary/30 text-primary shrink-0">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              {title && (
                <h2 className="font-headline text-title-md text-on-surface truncate">{title}</h2>
              )}
              {subtitle && (
                <p className="font-body text-label-sm text-on-surface-variant mt-0.5">{subtitle}</p>
              )}
            </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}

      <div className={clsx((title || icon || action) ? 'px-gutter-lg pb-gutter-lg pt-gutter-sm' : 'p-gutter-lg')}>
        {children}
      </div>
    </div>
  );
}
