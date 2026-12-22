import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole } from '../../middleware/tenancy.js';
import { requireWritableSubscription } from '../../services/billing/entitlementService.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  getClass5CourseHub,
  getMyClass5Gamification,
  provisionClass5CourseCurriculum,
  saveClass5ReadingProgress,
  streamClass5Textbook,
  streamClass5Video,
} from './class5Controller.js';

const router = Router();

router.use(requireAuth, enforceStrictSessionTenant);

router.get('/gamification/me', asyncHandler(getMyClass5Gamification));
router.get('/courses/:courseId/hub', asyncHandler(getClass5CourseHub));
router.post(
  '/courses/:courseId/provision-curriculum',
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(provisionClass5CourseCurriculum)
);
router.post('/courses/:courseId/reading-progress', asyncHandler(saveClass5ReadingProgress));
router.get('/courses/:courseId/media/textbook', asyncHandler(streamClass5Textbook));
router.get('/courses/:courseId/media/videos/:slot', asyncHandler(streamClass5Video));

export default router;
