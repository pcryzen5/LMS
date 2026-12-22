import { requireWritableSubscription } from '../../services/billing/entitlementService.js';
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole } from '../../middleware/tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createAssignment,
  downloadAssignmentAttachment,
  getAssignmentById,
  gradeAssignmentSubmission,
  listAssignments,
  listAssignmentSubmissions,
  submitAssignment,
  updateAssignment,
} from './assignmentController.js';

const router = Router();

router.use(requireAuth, enforceStrictSessionTenant);

router.get(
  '/submissions/:submissionId/attachment',
  asyncHandler(downloadAssignmentAttachment)
);

router.get('/', asyncHandler(listAssignments));
router.post('/', requireMinimumRole('TEACHER'), requireWritableSubscription, asyncHandler(createAssignment));
router.get('/:assignmentId', asyncHandler(getAssignmentById));
router.patch('/:assignmentId', requireMinimumRole('TEACHER'), asyncHandler(updateAssignment));
router.post('/:assignmentId/submit', asyncHandler(submitAssignment));
router.get(
  '/:assignmentId/submissions',
  requireMinimumRole('TEACHER'),
  asyncHandler(listAssignmentSubmissions)
);
router.patch(
  '/:assignmentId/submissions/:submissionId/grade',
  requireMinimumRole('TEACHER'),
  asyncHandler(gradeAssignmentSubmission)
);

export default router;
