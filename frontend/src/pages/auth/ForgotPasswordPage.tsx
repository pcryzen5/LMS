import { ArrowLeft, CheckCircle, Mail } from 'lucide-react';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { api } from '../../services/api';

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [message, setMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const res = await api.post<{ message: string }>('/auth/forgot-password', { email });
      setMessage(res.message);
      setSubmitted(true);
    } catch {
      // Security: Generic response even on error
      setMessage(
        'If an account exists with that email address, password reset instructions have been sent.'
      );
      setSubmitted(true);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-[80vh] items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
      <div className="w-full max-w-md space-y-6 animate-fade-in">
        <div className="text-center">
          <h2 className="font-display text-2xl font-bold text-ink-primary tracking-tight">
            Reset your password
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Enter your account email to receive recovery instructions.
          </p>
        </div>

        <Card variant="elevated">
          {submitted ? (
            <div className="text-center space-y-4 py-4">
              <div className="flex h-12 w-12 mx-auto items-center justify-center rounded-2xl bg-brandGreen-50 border border-brandGreen-200/80 text-brandGreen-600">
                <CheckCircle className="h-6 w-6" />
              </div>
              <h3 className="font-display text-base font-semibold text-ink-primary">
                Instructions Dispatched
              </h3>
              <p className="text-sm text-ink-secondary">{message}</p>
              <div className="pt-2">
                <Link to="/login">
                  <Button variant="outline" className="w-full">
                    Return to Sign In
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                label="Email address"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                required
                autoComplete="email"
              />

              <Button type="submit" variant="gradient" className="w-full" isLoading={isLoading}>
                <Mail className="h-4 w-4 mr-2" /> Send Reset Link
              </Button>

              <div className="text-center pt-2">
                <Link
                  to="/login"
                  className="inline-flex items-center text-xs font-medium text-ink-muted hover:text-brandBlue-700 transition-colors"
                >
                  <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Sign In
                </Link>
              </div>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
};
