import { Building2, CheckCircle, XCircle } from 'lucide-react';
import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { Tenant } from '../../types';

export const AcceptInvitationPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const navigate = useNavigate();
  const { user, refreshAuth } = useAuth();
  const { success, error } = useToast();

  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<'idle' | 'accepted' | 'error'>('idle');
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const handleAccept = async () => {
    if (!token) {
      setErrorMessage('Invitation token is missing.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await api.post<{ tenant: Tenant; message: string }>(
        '/tenants/invitations/accept',
        { token }
      );
      setTenant(res.tenant);
      setStatus('accepted');
      await refreshAuth();
      success(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to accept invitation';
      setStatus('error');
      setErrorMessage(msg);
      error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-[70vh] items-center justify-center p-4">
      <Card className="max-w-md w-full text-center py-8">
        {!user ? (
          <div className="space-y-4">
            <Building2 className="h-10 w-10 text-brand-600 mx-auto" />
            <h3 className="text-lg font-bold text-slate-900">Sign in to accept invitation</h3>
            <p className="text-sm text-slate-600">
              You must be logged in to an account to accept an organization invitation.
            </p>
            <div className="pt-2">
              <Link to={`/login?redirect=/invitations/accept?token=${token}`}>
                <Button className="w-full">Sign In / Register</Button>
              </Link>
            </div>
          </div>
        ) : status === 'accepted' ? (
          <div className="space-y-4">
            <div className="flex h-12 w-12 mx-auto items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle className="h-6 w-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Welcome to {tenant?.name}!</h3>
            <p className="text-sm text-slate-600">
              You have successfully joined the organization. You can now access its courses and resources.
            </p>
            <div className="pt-2">
              <Button onClick={() => navigate('/dashboard')}>Go to Dashboard</Button>
            </div>
          </div>
        ) : status === 'error' ? (
          <div className="space-y-4">
            <div className="flex h-12 w-12 mx-auto items-center justify-center rounded-full bg-red-100 text-red-600">
              <XCircle className="h-6 w-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Invitation Failed</h3>
            <p className="text-sm text-red-600">{errorMessage}</p>
            <div className="pt-2">
              <Link to="/dashboard">
                <Button variant="outline">Back to Dashboard</Button>
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <Building2 className="h-10 w-10 text-brand-600 mx-auto" />
            <h3 className="text-lg font-bold text-slate-900">Organization Invitation</h3>
            <p className="text-sm text-slate-600">
              You have been invited to collaborate in an educational workspace. Click below to accept and join.
            </p>
            <div className="pt-2">
              <Button onClick={handleAccept} isLoading={isLoading} className="w-full">
                Accept Invitation
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};
