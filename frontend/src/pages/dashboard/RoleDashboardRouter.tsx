import React, { lazy } from 'react';
import { useAuth } from '../../context/AuthContext';

// Lazy-load each role's dashboard so users only download their active role's view
const AdminDashboard = lazy(() =>
  import('./AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const DashboardPage = lazy(() =>
  import('./DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const StudentDashboard = lazy(() =>
  import('./StudentDashboard').then((m) => ({ default: m.StudentDashboard }))
);
const TeacherPortalPage = lazy(() =>
  import('../portals/TeacherPortalPage').then((m) => ({ default: m.TeacherPortalPage }))
);
const GuardianPortalPage = lazy(() =>
  import('../portals/GuardianPortalPage').then((m) => ({ default: m.GuardianPortalPage }))
);
const PlatformAdminPage = lazy(() =>
  import('../portals/PlatformAdminPage').then((m) => ({ default: m.PlatformAdminPage }))
);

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
