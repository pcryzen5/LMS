import { ArrowLeft, ShieldAlert } from 'lucide-react';
import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';

export const ForbiddenPage: React.FC = () => {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center p-4 text-center animate-fade-in">
      <div className="glass-elevated rounded-3xl p-8 max-w-md w-full flex flex-col items-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 border border-red-200/80 text-red-600 mb-6 shadow-glass-sm">
          <ShieldAlert className="h-8 w-8" />
        </div>
        <h1 className="font-display text-3xl font-extrabold text-ink-primary tracking-tight">
          403 — Access Denied
        </h1>
        <p className="mt-2 text-sm text-ink-secondary max-w-md">
          You do not have permission to access this resource or organization. If you believe this is in error, please contact your administrator.
        </p>
        <div className="mt-6 flex gap-3">
          <Link to="/dashboard">
            <Button variant="outline">
              <ArrowLeft className="h-4 w-4 mr-2" /> Back to Dashboard
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
};
