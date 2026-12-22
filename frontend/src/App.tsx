import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { CardSkeleton } from './components/ui/Skeleton';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { DashboardLayout } from './layouts/DashboardLayout';
import { PublicLayout } from './layouts/PublicLayout';

// Route-level fallback for lazy-loaded pages
const RouteFallback: React.FC = () => (
  <div className="mx-auto w-full max-w-5xl p-6 space-y-4">
    <CardSkeleton />
  </div>
);

// Public & Auth routes
const LoginPage = lazy(() =>
  import('./pages/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = lazy(() =>
  import('./pages/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage }))
);
const VerifyEmailPage = lazy(() =>
  import('./pages/auth/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage }))
);
const AcceptInvitationPage = lazy(() =>
  import('./pages/tenants/AcceptInvitationPage').then((m) => ({ default: m.AcceptInvitationPage }))
);
const CertificateVerifyPage = lazy(() =>
  import('./pages/public/CertificateVerifyPage').then((m) => ({ default: m.CertificateVerifyPage }))
);
const ForbiddenPage = lazy(() =>
  import('./pages/public/ForbiddenPage').then((m) => ({ default: m.ForbiddenPage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/public/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);

// Core Dashboard & Account routes
const RoleDashboardRouter = lazy(() =>
  import('./pages/dashboard/RoleDashboardRouter').then((m) => ({ default: m.RoleDashboardRouter }))
);
const ProfilePage = lazy(() =>
  import('./pages/dashboard/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const AuditLogsPage = lazy(() =>
  import('./pages/dashboard/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage }))
);
const NotificationsPage = lazy(() =>
  import('./pages/notifications/NotificationsPage').then((m) => ({ default: m.NotificationsPage }))
);
const AiTutorPage = lazy(() =>
  import('./pages/ai/AiTutorPage').then((m) => ({ default: m.AiTutorPage }))
);

// Curriculum, Courses & Learning routes
const ClassesPage = lazy(() =>
  import('./pages/classes/ClassesPage').then((m) => ({ default: m.ClassesPage }))
);
const CourseCatalog = lazy(() =>
  import('./pages/public/CourseCatalog').then((m) => ({ default: m.CourseCatalog }))
);
const CourseDetailPage = lazy(() =>
  import('./pages/courses/CourseDetailPage').then((m) => ({ default: m.CourseDetailPage }))
);
const Class5StudioPage = lazy(() =>
  import('./pages/class5/Class5StudioPage').then((m) => ({ default: m.Class5StudioPage }))
);
const LessonPlayer = lazy(() =>
  import('./components/LessonPlayer').then((m) => ({ default: m.LessonPlayer }))
);

// Assessments, Labs & Certificates routes
const AssessmentsPage = lazy(() =>
  import('./pages/assessments/AssessmentsPage').then((m) => ({ default: m.AssessmentsPage }))
);
const QuizDetailPage = lazy(() =>
  import('./pages/assessments/QuizDetailPage').then((m) => ({ default: m.QuizDetailPage }))
);
const AssignmentDetailPage = lazy(() =>
  import('./pages/assessments/AssignmentDetailPage').then((m) => ({ default: m.AssignmentDetailPage }))
);
const CodingLabPage = lazy(() =>
  import('./pages/coding/CodingLabPage').then((m) => ({ default: m.CodingLabPage }))
);
const CertificatesPage = lazy(() =>
  import('./pages/certificates/CertificatesPage').then((m) => ({ default: m.CertificatesPage }))
);

// Portals, Tenant Admin & Billing routes
const TeacherPortalPage = lazy(() =>
  import('./pages/portals/TeacherPortalPage').then((m) => ({ default: m.TeacherPortalPage }))
);
const AdminAnalyticsPage = lazy(() =>
  import('./pages/portals/AdminAnalyticsPage').then((m) => ({ default: m.AdminAnalyticsPage }))
);
const GuardianLinksPage = lazy(() =>
  import('./pages/portals/GuardianLinksPage').then((m) => ({ default: m.GuardianLinksPage }))
);
const GuardianPortalPage = lazy(() =>
  import('./pages/portals/GuardianPortalPage').then((m) => ({ default: m.GuardianPortalPage }))
);
const PlatformAdminPage = lazy(() =>
  import('./pages/portals/PlatformAdminPage').then((m) => ({ default: m.PlatformAdminPage }))
);
const PlatformBillingPage = lazy(() =>
  import('./pages/billing/PlatformBillingPage').then((m) => ({ default: m.PlatformBillingPage }))
);
const BillingPage = lazy(() =>
  import('./pages/billing/BillingPage').then((m) => ({ default: m.BillingPage }))
);
const CreateTenantPage = lazy(() =>
  import('./pages/tenants/CreateTenantPage').then((m) => ({ default: m.CreateTenantPage }))
);
const TenantSettingsPage = lazy(() =>
  import('./pages/tenants/TenantSettingsPage').then((m) => ({ default: m.TenantSettingsPage }))
);
const TenantMembersPage = lazy(() =>
  import('./pages/tenants/TenantMembersPage').then((m) => ({ default: m.TenantMembersPage }))
);

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              {/* Public Layout */}
              <Route element={<PublicLayout />}>
                <Route path="/" element={<LoginPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/verify-email" element={<VerifyEmailPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/invitations/accept" element={<AcceptInvitationPage />} />
                <Route path="/verify-certificate" element={<CertificateVerifyPage />} />
                <Route path="/verify-certificate/:code" element={<CertificateVerifyPage />} />
                <Route path="/forbidden" element={<ForbiddenPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>

              {/* Authenticated Dashboard Layout */}
              <Route element={<DashboardLayout />}>
                <Route path="/dashboard" element={<RoleDashboardRouter />} />
                <Route path="/classes" element={<ClassesPage />} />
                <Route path="/tenants/:tenantId/classes" element={<ClassesPage />} />
                <Route path="/catalog" element={<CourseCatalog />} />
                <Route path="/courses/:courseId" element={<CourseDetailPage />} />
                <Route path="/class5/:courseId" element={<Class5StudioPage />} />
                <Route path="/lessons/:lessonId" element={<LessonPlayer />} />
                <Route path="/assessments" element={<AssessmentsPage />} />
                <Route path="/quizzes/:quizId" element={<QuizDetailPage />} />
                <Route path="/assignments/:assignmentId" element={<AssignmentDetailPage />} />
                <Route path="/coding-labs/:exerciseId" element={<CodingLabPage />} />
                <Route path="/certificates" element={<CertificatesPage />} />
                <Route path="/teacher" element={<TeacherPortalPage />} />
                <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
                <Route path="/tenants/:tenantId/guardians" element={<GuardianLinksPage />} />
                <Route path="/guardian" element={<GuardianPortalPage />} />
                <Route path="/platform" element={<PlatformAdminPage />} />
                <Route path="/platform/billing" element={<PlatformBillingPage />} />
                <Route path="/billing" element={<BillingPage />} />
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route path="/ai-tutor" element={<AiTutorPage />} />
                <Route path="/tenants/create" element={<CreateTenantPage />} />
                <Route path="/tenants/:tenantId/settings" element={<TenantSettingsPage />} />
                <Route path="/tenants/:tenantId/members" element={<TenantMembersPage />} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="/audit" element={<AuditLogsPage />} />
              </Route>
            </Routes>
          </Suspense>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
};

export default App;
