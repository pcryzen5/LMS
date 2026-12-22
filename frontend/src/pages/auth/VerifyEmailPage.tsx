import { CheckCircle, XCircle } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { api } from '../../services/api';

export const VerifyEmailPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) {
      setStatus('error');
      setMessage('No verification token provided in the link.');
      return;
    }

    api
      .post<{ message: string }>('/auth/verify-email', { token })
      .then((res) => {
        setStatus('success');
        setMessage(res.message);
      })
      .catch((err) => {
        setStatus('error');
        setMessage(err instanceof Error ? err.message : 'Verification failed or expired.');
      });
  }, [token]);

  return (
    <div className="flex min-h-[70vh] items-center justify-center p-4">
      <Card variant="elevated" className="max-w-md w-full text-center py-8 animate-fade-in">
        {status === 'loading' && (
          <div className="space-y-4">
            <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-brandTeal-500 border-t-transparent" />
            <h3 className="font-display text-lg font-semibold text-ink-primary">
              Verifying your email...
            </h3>
            <p className="text-sm text-ink-muted">Please wait while we validate your token.</p>
          </div>
        )}

        {status === 'success' && (
          <div className="space-y-4">
            <div className="flex h-12 w-12 mx-auto items-center justify-center rounded-2xl bg-brandGreen-50 border border-brandGreen-200/80 text-brandGreen-600">
              <CheckCircle className="h-6 w-6" />
            </div>
            <h3 className="font-display text-lg font-semibold text-ink-primary">Email Verified!</h3>
            <p className="text-sm text-ink-secondary">{message}</p>
            <div className="pt-2">
              <Link to="/dashboard">
                <Button variant="gradient">Continue to Dashboard</Button>
              </Link>
            </div>
          </div>
        )}

        {status === 'error' && (
          <div className="space-y-4">
            <div className="flex h-12 w-12 mx-auto items-center justify-center rounded-2xl bg-red-50 border border-red-200/80 text-red-600">
              <XCircle className="h-6 w-6" />
            </div>
            <h3 className="font-display text-lg font-semibold text-ink-primary">
              Verification Failed
            </h3>
            <p className="text-sm text-red-600">{message}</p>
            <div className="pt-2">
              <Link to="/login">
                <Button variant="outline">Back to Sign In</Button>
              </Link>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};
