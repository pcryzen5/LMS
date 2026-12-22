import { requireWritableSubscription } from '../../services/billing/entitlementService.js';
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole, resolveTenantContext } from '../../middleware/tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  addLesson,
  addSection,
  bulkEnrollCourseStudents,
  createCourse,
  deleteCourse,
  deleteLesson,
  deleteSection,
  getCourseById,
  getPlaybackToken,
  listCourses,
  listCourseStudents,
  listMediaAssets,
  removeStudentFromCourse,
  replaceCourseTeachers,
  requestVideoUploadUrl,
  updateCourse,
  updateLesson,
  updateSection,
} from './courseController.js';
import {
  enrollInCourse,
  getCourseProgressSummary,
} from './enrollmentController.js';
import {
  deleteLessonResource,
  uploadLessonResource,
} from './lessonResourceController.js';

const router = Router();

// Public/student-facing course reading
router.get('/', requireAuth, resolveTenantContext, asyncHandler(listCourses));
router.get('/:courseId', requireAuth, resolveTenantContext, asyncHandler(getCourseById));
router.post('/:courseId/enroll', requireAuth, enforceStrictSessionTenant, asyncHandler(enrollInCourse));
router.get(
  '/:courseId/progress',
  requireAuth,
  enforceStrictSessionTenant,
  asyncHandler(getCourseProgressSummary)
);

// Course-level teacher & student assignments (scoped)
router.put(
  '/:courseId/teachers',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(replaceCourseTeachers)
);
router.get(
  '/:courseId/students',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TEACHER'),
  asyncHandler(listCourseStudents)
);
router.post(
  '/:courseId/enrollments/bulk',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(bulkEnrollCourseStudents)
);
router.delete(
  '/:courseId/enrollments/:studentUserId',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(removeStudentFromCourse)
);

// Authoring routes (Teachers, Admins, Owners)
router.post(
  '/',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(createCourse)
);

router.patch(
  '/:courseId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(updateCourse)
);

router.delete(
  '/:courseId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(deleteCourse)
);

router.post(
  '/:courseId/sections',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(addSection)
);

router.patch(
  '/sections/:sectionId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(updateSection)
);

router.delete(
  '/sections/:sectionId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(deleteSection)
);

router.post(
  '/sections/:sectionId/lessons',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(addLesson)
);

router.patch(
  '/lessons/:lessonId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(updateLesson)
);

router.delete(
  '/lessons/:lessonId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(deleteLesson)
);

// Private document uploads attached to lessons (PDF, Word, PPT, Excel, TXT, Images)
router.post(
  '/lessons/:lessonId/resources',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(uploadLessonResource)
);

router.delete(
  '/lessons/:lessonId/resources/:resourceId',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(deleteLessonResource)
);

// Cloudflare Stream Media Library & Direct Upload Tickets
router.get(
  '/media/assets',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  asyncHandler(listMediaAssets)
);

router.post(
  '/media/direct-upload',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(requestVideoUploadUrl)
);

router.get(
  '/media/:videoId/playback-token',
  requireAuth,
  resolveTenantContext,
  asyncHandler(getPlaybackToken)
);

export default router;
