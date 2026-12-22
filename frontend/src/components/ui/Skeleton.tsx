import React from 'react';
import { cn } from '../../utils/cn';

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => {
  return <div className={cn('animate-pulse rounded-xl bg-brandTeal-900/10', className)} />;
};

export const CardSkeleton: React.FC = () => {
  return (
    <div className="rounded-2xl glass-surface p-6 space-y-4">
      <Skeleton className="h-6 w-1/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
};
