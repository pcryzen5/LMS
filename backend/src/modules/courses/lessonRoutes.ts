import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  getLessonDetail,
  getLessonProgress,
  saveLessonProgress,
} from './enrollmentController.js';
import { downloadLessonResource } from './lessonResourceController.js';

const router = Router();

router.use(requireAuth, enforceStrictSessionTenant);

router.get('/:lessonId', asyncHandler(getLessonDetail));
router.get('/:lessonId/resources/:resourceId/file', asyncHandler(downloadLessonResource));
router.get('/:lessonId/progress', asyncHandler(getLessonProgress));
router.post('/:lessonId/progress', asyncHandler(saveLessonProgress));

export default router;
