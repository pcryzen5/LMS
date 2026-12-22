import { Building2, Plus } from 'lucide-react';
import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { useAuth } from '../../context/AuthContext';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Welcome, {user?.firstName}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Select an active organization from the workspace switcher to begin.
          </p>
        </div>

        {user?.isPlatformAdmin && (
          <Link to="/tenants/create">
            <Button variant="green" size="sm">
              <Plus className="h-4 w-4 mr-1.5" /> New Organization
            </Button>
          </Link>
        )}
      </div>

      <EmptyState
        icon={<Building2 className="h-8 w-8" />}
        title="No Active Organization Selected"
        description={
          user?.isPlatformAdmin
            ? 'Create a new school or academy organization, or choose an existing workspace from the sidebar.'
            : 'You are not currently assigned to an active organization. Contact your school administrator for access.'
        }
        {...(user?.isPlatformAdmin
          ? {
              actionLabel: 'Create Organization',
              onAction: () => navigate('/tenants/create'),
            }
          : {})}
      />
    </div>
  );
};
