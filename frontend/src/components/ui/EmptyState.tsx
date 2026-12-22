import { FolderOpen } from 'lucide-react';
import React from 'react';
import { Button } from './Button';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}) => {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-brandTeal-300/60 glass-surface p-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[image:var(--gradient-brand-soft)] border border-brandTeal-200/70 text-brandBlue-600 mb-4 shadow-glass-sm">
        {icon || <FolderOpen className="h-6 w-6" />}
      </div>
      <h3 className="font-display text-base font-semibold text-ink-primary">{title}</h3>
      <p className="mt-1 text-sm text-ink-secondary max-w-sm">{description}</p>
      {actionLabel && onAction && (
        <div className="mt-6">
          <Button variant="gradient" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
};
