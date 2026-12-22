import { Router } from 'express';
import { requireAuth, requirePlatformAdmin } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole, resolveTenantContext } from '../../middleware/tenancy.js';
import { requireWritableSubscription } from '../../services/billing/entitlementService.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  bootstrapGradesOneToTen,
  getStudentScopedProfile,
} from '../classes/classController.js';
import { classRoutes, subjectRoutes } from '../classes/classRoutes.js';
import {
  bulkEnrollCourseStudents,
  listCourseStudents,
  removeStudentFromCourse,
  replaceCourseTeachers,
} from '../courses/courseController.js';
import {
  enrollInCourse,
  getCourseProgressSummary,
  getLessonDetail,
  getLessonProgress,
  listTenantCoursesForLearner,
  saveLessonProgress,
} from '../courses/enrollmentController.js';
import {
  acceptInvitation,
  createGrade,
  createMember,
  createTenant,
  deleteGrade,
  deleteMember,
  getMemberById,
  getMyTenants,
  getTenantDetails,
  inviteMember,
  listGrades,
  listMembers,
  updateGrade,
  updateMember,
  updateTenantSettings,
} from './tenantController.js';

const router = Router();

// Global tenant endpoints
router.post('/', requireAuth, requirePlatformAdmin, asyncHandler(createTenant));
router.get('/my', requireAuth, asyncHandler(getMyTenants));
router.post('/invitations/accept', requireAuth, asyncHandler(acceptInvitation));

// Tenant-scoped Subjects & Google Classroom-style Classes
router.use('/:tenantId/subjects', subjectRoutes);
router.use('/:tenantId/classes', classRoutes);

// Tenant-scoped Student Profile (strictly scoped for TEACHER to assigned classes)
router.get(
  '/:tenantId/students/:studentUserId',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TEACHER'),
  asyncHandler(getStudentScopedProfile)
);

// Tenant-scoped endpoints (enforcing tenant isolation and membership)
router.get('/:tenantId', requireAuth, resolveTenantContext, asyncHandler(getTenantDetails));
router.patch(
  '/:tenantId/settings',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(updateTenantSettings)
);
router.post(
  '/:tenantId/invitations',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(inviteMember)
);
router.get('/:tenantId/members', requireAuth, resolveTenantContext, asyncHandler(listMembers));
router.get(
  '/:tenantId/members/:memberId',
  requireAuth,
  resolveTenantContext,
  asyncHandler(getMemberById)
);
router.post(
  '/:tenantId/members',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(createMember)
);
router.patch(
  '/:tenantId/members/:memberId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(updateMember)
);
router.delete(
  '/:tenantId/members/:memberId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(deleteMember)
);

// Grade / Cohort management routes (tenant-scoped)
router.get('/:tenantId/grades', requireAuth, resolveTenantContext, asyncHandler(listGrades));
router.post(
  '/:tenantId/grades',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(createGrade)
);
router.post(
  '/:tenantId/grades/bootstrap',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(bootstrapGradesOneToTen)
);
router.patch(
  '/:tenantId/grades/:gradeId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(updateGrade)
);
router.delete(
  '/:tenantId/grades/:gradeId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(deleteGrade)
);

// Phase 3 tenant-scoped learner routes (strict session-tenant & grade gating)
router.get(
  '/:tenantId/courses',
  requireAuth,
  enforceStrictSessionTenant,
  asyncHandler(listTenantCoursesForLearner)
);
router.post(
  '/:tenantId/courses/:courseId/enroll',
  requireAuth,
  enforceStrictSessionTenant,
  asyncHandler(enrollInCourse)
);
router.put(
  '/:tenantId/courses/:courseId/teachers',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(replaceCourseTeachers)
);
router.get(
  '/:tenantId/courses/:courseId/students',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TEACHER'),
  asyncHandler(listCourseStudents)
);
router.post(
  '/:tenantId/courses/:courseId/enrollments/bulk',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(bulkEnrollCourseStudents)
);
router.delete(
  '/:tenantId/courses/:courseId/enrollments/:studentUserId',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(removeStudentFromCourse)
);
router.get(
  '/:tenantId/courses/:courseId/progress',
  requireAuth,
  enforceStrictSessionTenant,
  asyncHandler(getCourseProgressSummary)
);
router.get(
  '/:tenantId/lessons/:lessonId',
  requireAuth,
  enforceStrictSessionTenant,
  asyncHandler(getLessonDetail)
);
router.get(
  '/:tenantId/lessons/:lessonId/progress',
  requireAuth,
  enforceStrictSessionTenant,
  asyncHandler(getLessonProgress)
);
router.post(
  '/:tenantId/lessons/:lessonId/progress',
  requireAuth,
  enforceStrictSessionTenant,
  asyncHandler(saveLessonProgress)
);

export default router;
