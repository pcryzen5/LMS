import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { CardSkeleton } from './components/ui/Skeleton';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { DashboardLayout } from './layouts/DashboardLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { routeLoaders } from './routes/routeLoaders';

// Route-level fallback for lazy-loaded public routes
const RouteFallback: React.FC = () => (
  <div className="mx-auto w-full max-w-5xl p-6 space-y-4">
    <CardSkeleton />
  </div>
);

// Public & Auth routes
const LoginPage = lazy(routeLoaders.login);
const ForgotPasswordPage = lazy(routeLoaders.forgotPassword);
const ResetPasswordPage = lazy(routeLoaders.resetPassword);
const VerifyEmailPage = lazy(routeLoaders.verifyEmail);
const AcceptInvitationPage = lazy(routeLoaders.acceptInvitation);
const CertificateVerifyPage = lazy(routeLoaders.verifyCertificate);
const ForbiddenPage = lazy(routeLoaders.forbidden);
const NotFoundPage = lazy(routeLoaders.notFound);

// Core Dashboard & Account routes
const RoleDashboardRouter = lazy(routeLoaders.dashboard);
const ProfilePage = lazy(routeLoaders.profile);
const AuditLogsPage = lazy(routeLoaders.audit);
const NotificationsPage = lazy(routeLoaders.notifications);
const AiTutorPage = lazy(routeLoaders.aiTutor);

// Curriculum, Courses & Learning routes
const ClassesPage = lazy(routeLoaders.classes);
const CourseCatalog = lazy(routeLoaders.catalog);
const CourseDetailPage = lazy(routeLoaders.courseDetail);
const Class5StudioPage = lazy(routeLoaders.class5Studio);
const LessonPlayer = lazy(routeLoaders.lessonPlayer);

// Assessments, Labs & Certificates routes
const AssessmentsPage = lazy(routeLoaders.assessments);
const QuizDetailPage = lazy(routeLoaders.quizDetail);
const AssignmentDetailPage = lazy(routeLoaders.assignmentDetail);
const CodingLabPage = lazy(routeLoaders.codingLab);
const CertificatesPage = lazy(routeLoaders.certificates);

// Portals, Tenant Admin & Billing routes
const TeacherPortalPage = lazy(routeLoaders.teacher);
const AdminAnalyticsPage = lazy(routeLoaders.adminAnalytics);
const GuardianLinksPage = lazy(routeLoaders.guardianLinks);
const GuardianPortalPage = lazy(routeLoaders.guardian);
const PlatformAdminPage = lazy(routeLoaders.platform);
const PlatformBillingPage = lazy(routeLoaders.platformBilling);
const BillingPage = lazy(routeLoaders.billing);
const CreateTenantPage = lazy(routeLoaders.createTenant);
const TenantSettingsPage = lazy(routeLoaders.tenantSettings);
const TenantMembersPage = lazy(routeLoaders.tenantMembers);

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
