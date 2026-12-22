import { AlertTriangle } from 'lucide-react';
import React from 'react';
import { Button } from './Button';

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Something went wrong',
  message,
  onRetry,
}) => {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-red-200/80 bg-red-50/80 backdrop-blur-md p-8 text-center shadow-glass-sm">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100/90 text-red-600 mb-3">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h3 className="font-display text-base font-semibold text-ink-primary">{title}</h3>
      <p className="mt-1 text-sm text-ink-secondary max-w-md">{message}</p>
      {onRetry && (
        <div className="mt-5">
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
};
