/**
 * Shared dynamic-import loaders for route-level code splitting and hover/focus prefetching.
 * Reusing the same loader functions lets React.lazy and nav link prefetching hit Vite's module cache.
 */
export const routeLoaders = {
  // Public & Auth
  login: () => import('../pages/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
  forgotPassword: () =>
    import('../pages/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
  resetPassword: () =>
    import('../pages/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
  verifyEmail: () =>
    import('../pages/auth/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage })),
  acceptInvitation: () =>
    import('../pages/tenants/AcceptInvitationPage').then((m) => ({
      default: m.AcceptInvitationPage,
    })),
  verifyCertificate: () =>
    import('../pages/public/CertificateVerifyPage').then((m) => ({
      default: m.CertificateVerifyPage,
    })),
  forbidden: () => import('../pages/public/ForbiddenPage').then((m) => ({ default: m.ForbiddenPage })),
  notFound: () => import('../pages/public/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),

  // Core Dashboard & Account
  dashboard: () =>
    import('../pages/dashboard/RoleDashboardRouter').then((m) => ({
      default: m.RoleDashboardRouter,
    })),
  profile: () =>
    import('../pages/dashboard/ProfilePage').then((m) => ({ default: m.ProfilePage })),
  audit: () =>
    import('../pages/dashboard/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })),
  notifications: () =>
    import('../pages/notifications/NotificationsPage').then((m) => ({
      default: m.NotificationsPage,
    })),
  aiTutor: () => import('../pages/ai/AiTutorPage').then((m) => ({ default: m.AiTutorPage })),

  // Curriculum, Courses & Learning
  classes: () => import('../pages/classes/ClassesPage').then((m) => ({ default: m.ClassesPage })),
  catalog: () =>
    import('../pages/public/CourseCatalog').then((m) => ({ default: m.CourseCatalog })),
  courseDetail: () =>
    import('../pages/courses/CourseDetailPage').then((m) => ({ default: m.CourseDetailPage })),
  class5Studio: () =>
    import('../pages/class5/Class5StudioPage').then((m) => ({ default: m.Class5StudioPage })),
  lessonPlayer: () =>
    import('../components/LessonPlayer').then((m) => ({ default: m.LessonPlayer })),

  // Assessments, Labs & Certificates
  assessments: () =>
    import('../pages/assessments/AssessmentsPage').then((m) => ({ default: m.AssessmentsPage })),
  quizDetail: () =>
    import('../pages/assessments/QuizDetailPage').then((m) => ({ default: m.QuizDetailPage })),
  assignmentDetail: () =>
    import('../pages/assessments/AssignmentDetailPage').then((m) => ({
      default: m.AssignmentDetailPage,
    })),
  codingLab: () =>
    import('../pages/coding/CodingLabPage').then((m) => ({ default: m.CodingLabPage })),
  certificates: () =>
    import('../pages/certificates/CertificatesPage').then((m) => ({ default: m.CertificatesPage })),

  // Portals, Tenant Admin & Billing
  teacher: () =>
    import('../pages/portals/TeacherPortalPage').then((m) => ({ default: m.TeacherPortalPage })),
  adminAnalytics: () =>
    import('../pages/portals/AdminAnalyticsPage').then((m) => ({ default: m.AdminAnalyticsPage })),
  guardianLinks: () =>
    import('../pages/portals/GuardianLinksPage').then((m) => ({ default: m.GuardianLinksPage })),
  guardian: () =>
    import('../pages/portals/GuardianPortalPage').then((m) => ({ default: m.GuardianPortalPage })),
  platform: () =>
    import('../pages/portals/PlatformAdminPage').then((m) => ({ default: m.PlatformAdminPage })),
  platformBilling: () =>
    import('../pages/billing/PlatformBillingPage').then((m) => ({ default: m.PlatformBillingPage })),
  billing: () => import('../pages/billing/BillingPage').then((m) => ({ default: m.BillingPage })),
  createTenant: () =>
    import('../pages/tenants/CreateTenantPage').then((m) => ({ default: m.CreateTenantPage })),
  tenantSettings: () =>
    import('../pages/tenants/TenantSettingsPage').then((m) => ({ default: m.TenantSettingsPage })),
  tenantMembers: () =>
    import('../pages/tenants/TenantMembersPage').then((m) => ({ default: m.TenantMembersPage })),
};

const prefetchedPaths = new Set<string>();

function resolveLoaderForPath(pathname: string): (() => Promise<unknown>) | null {
  if (pathname === '/dashboard') return routeLoaders.dashboard;
  if (pathname === '/notifications') return routeLoaders.notifications;
  if (pathname === '/classes') return routeLoaders.classes;
  if (pathname === '/catalog') return routeLoaders.catalog;
  if (pathname === '/assessments') return routeLoaders.assessments;
  if (pathname === '/certificates') return routeLoaders.certificates;
  if (pathname === '/ai-tutor') return routeLoaders.aiTutor;
  if (pathname === '/teacher') return routeLoaders.teacher;
  if (pathname === '/guardian') return routeLoaders.guardian;
  if (pathname === '/admin/analytics') return routeLoaders.adminAnalytics;
  if (pathname === '/billing') return routeLoaders.billing;
  if (pathname === '/audit') return routeLoaders.audit;
  if (pathname === '/profile') return routeLoaders.profile;
  if (pathname === '/platform') return routeLoaders.platform;
  if (pathname === '/platform/billing') return routeLoaders.platformBilling;
  if (pathname === '/tenants/create') return routeLoaders.createTenant;
  if (pathname.endsWith('/members')) return routeLoaders.tenantMembers;
  if (pathname.endsWith('/guardians')) return routeLoaders.guardianLinks;
  if (pathname.endsWith('/settings')) return routeLoaders.tenantSettings;
  if (pathname.endsWith('/classes')) return routeLoaders.classes;
  return null;
}

export function prefetchRoute(pathname: string): void {
  if (prefetchedPaths.has(pathname)) return;
  const loader = resolveLoaderForPath(pathname);
  if (!loader) return;
  prefetchedPaths.add(pathname);
  void loader().catch(() => {
    prefetchedPaths.delete(pathname);
  });
}
