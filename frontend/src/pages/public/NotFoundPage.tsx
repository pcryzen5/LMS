import { ArrowLeft, FileQuestion } from 'lucide-react';
import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';

export const NotFoundPage: React.FC = () => {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center p-4 text-center animate-fade-in">
      <div className="glass-elevated rounded-3xl p-8 max-w-md w-full flex flex-col items-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[image:var(--gradient-brand-soft)] border border-brandTeal-200/70 text-brandBlue-600 mb-6 shadow-glass-sm">
          <FileQuestion className="h-8 w-8" />
        </div>
        <h1 className="font-display text-3xl font-extrabold text-ink-primary tracking-tight">
          404 — Page Not Found
        </h1>
        <p className="mt-2 text-sm text-ink-secondary max-w-sm">
          The page you are looking for does not exist or may have been moved to another location.
        </p>
        <div className="mt-6">
          <Link to="/">
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4 mr-2" /> Return to Home
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
};
