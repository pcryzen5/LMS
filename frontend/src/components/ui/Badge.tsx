import React from 'react';
import { cn } from '../../utils/cn';

export interface BadgeProps {
  children: React.ReactNode;
  variant?: 'blue' | 'green' | 'teal' | 'yellow' | 'red' | 'purple' | 'gray' | 'glass';
  size?: 'sm' | 'md';
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'gray',
  size = 'md',
}) => {
  const variants = {
    blue: 'bg-brandBlue-50/90 text-brandBlue-700 border-brandBlue-200/80',
    green: 'bg-brandGreen-50/90 text-brandGreen-700 border-brandGreen-200/80',
    teal: 'bg-brandTeal-50/90 text-brandTeal-800 border-brandTeal-200/80',
    yellow: 'bg-amber-50/90 text-amber-800 border-amber-200/80',
    red: 'bg-red-50/90 text-red-700 border-red-200/80',
    // Harmonized into oceanic aqua-teal while preserving legacy variant key
    purple: 'bg-brandTeal-50/90 text-brandTeal-800 border-brandTeal-200/80',
    gray: 'bg-white/75 text-ink-secondary border-[var(--glass-border)]',
    glass: 'glass-pill text-ink-primary',
  };

  const sizes = {
    sm: 'px-2 py-0.5 text-xs font-medium',
    md: 'px-2.5 py-1 text-xs font-semibold',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border backdrop-blur-xs',
        variants[variant],
        sizes[size]
      )}
    >
      {children}
    </span>
  );
};
