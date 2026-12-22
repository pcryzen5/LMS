import { CheckCircle, Lock } from 'lucide-react';
import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { api } from '../../services/api';

export const ResetPasswordPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!token) {
      setErrorMessage('Reset token is missing from the link.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.');
      return;
    }

    setIsLoading(true);

    try {
      await api.post('/auth/reset-password', { token, password });
      setIsSuccess(true);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Password reset failed or expired.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-[80vh] items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
      <div className="w-full max-w-md space-y-6 animate-fade-in">
        <div className="text-center">
          <h2 className="font-display text-2xl font-bold text-ink-primary tracking-tight">
            Set new password
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Please enter and confirm your updated secure password.
          </p>
        </div>

        <Card variant="elevated">
          {isSuccess ? (
            <div className="text-center space-y-4 py-4">
              <div className="flex h-12 w-12 mx-auto items-center justify-center rounded-2xl bg-brandGreen-50 border border-brandGreen-200/80 text-brandGreen-600">
                <CheckCircle className="h-6 w-6" />
              </div>
              <h3 className="font-display text-base font-semibold text-ink-primary">
                Password Updated
              </h3>
              <p className="text-sm text-ink-secondary">
                Your password has been reset successfully. You can now log in with your new credentials.
              </p>
              <div className="pt-2">
                <Link to="/login">
                  <Button variant="gradient" className="w-full">Sign In</Button>
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMessage && (
                <div className="rounded-xl bg-red-50/90 p-3 text-xs text-red-700 border border-red-200/80">
                  {errorMessage}
                </div>
              )}

              <Input
                label="New password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                helperText="Minimum 8 characters with at least one letter and one number"
                required
              />

              <Input
                label="Confirm new password"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                required
              />

              <Button type="submit" variant="gradient" className="w-full" isLoading={isLoading}>
                <Lock className="h-4 w-4 mr-2" /> Reset Password
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
};
