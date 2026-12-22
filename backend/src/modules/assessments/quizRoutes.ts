import { requireWritableSubscription } from '../../services/billing/entitlementService.js';
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole } from '../../middleware/tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  addQuizQuestion,
  checkQuizQuestionAnswer,
  createQuiz,
  deleteQuizQuestion,
  getMyQuizAttempts,
  getQuizById,
  gradeQuizAttemptByStaff,
  listQuizAttemptsForStaff,
  listQuizzes,
  startQuizAttempt,
  submitQuizAttempt,
  updateQuiz,
  updateQuizQuestion,
} from './quizController.js';

const router = Router();

router.use(requireAuth, enforceStrictSessionTenant);

router.get('/', asyncHandler(listQuizzes));
router.post('/', requireMinimumRole('TEACHER'), requireWritableSubscription, asyncHandler(createQuiz));
router.get('/:quizId', asyncHandler(getQuizById));
router.patch('/:quizId', requireMinimumRole('TEACHER'), asyncHandler(updateQuiz));
router.post('/:quizId/questions', requireMinimumRole('TEACHER'), asyncHandler(addQuizQuestion));
router.patch(
  '/:quizId/questions/:questionId',
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(updateQuizQuestion)
);
router.delete(
  '/:quizId/questions/:questionId',
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  asyncHandler(deleteQuizQuestion)
);

router.post('/:quizId/attempts', asyncHandler(startQuizAttempt));
router.post('/:quizId/attempts/:attemptId/check-answer', asyncHandler(checkQuizQuestionAnswer));
router.post('/:quizId/attempts/:attemptId/submit', asyncHandler(submitQuizAttempt));
router.get('/:quizId/attempts/my', asyncHandler(getMyQuizAttempts));
router.get('/:quizId/attempts', requireMinimumRole('TEACHER'), asyncHandler(listQuizAttemptsForStaff));
router.patch(
  '/:quizId/attempts/:attemptId/grade',
  requireMinimumRole('TEACHER'),
  asyncHandler(gradeQuizAttemptByStaff)
);

export default router;
