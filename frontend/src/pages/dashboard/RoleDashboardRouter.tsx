import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { GuardianPortalPage } from '../portals/GuardianPortalPage';
import { PlatformAdminPage } from '../portals/PlatformAdminPage';
import { TeacherPortalPage } from '../portals/TeacherPortalPage';
import { AdminDashboard } from './AdminDashboard';
import { DashboardPage } from './DashboardPage';
import { StudentDashboard } from './StudentDashboard';

export const RoleDashboardRouter: React.FC = () => {
  const { user, activeTenant } = useAuth();

  if (!activeTenant) {
    if (user?.isPlatformAdmin) {
      return <PlatformAdminPage />;
    }
    return <DashboardPage />;
  }

  switch (activeTenant.role) {
    case 'PARENT_GUARDIAN':
      return <GuardianPortalPage key={activeTenant.id} />;
    case 'TEACHER':
      return <TeacherPortalPage key={activeTenant.id} />;
    case 'TENANT_OWNER':
    case 'TENANT_ADMIN':
      return <AdminDashboard key={activeTenant.id} />;
    case 'STUDENT':
    default:
      return <StudentDashboard key={activeTenant.id} />;
  }
};
