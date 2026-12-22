import {
  ENTITLEMENT_KEYS,
  requireFeature,
  requireWritableSubscription,
} from '../../services/billing/entitlementService.js';
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole } from '../../middleware/tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createCodingExercise,
  getCodingExerciseById,
  getSandboxStatus,
  listCodingExercises,
  runCodingExercise,
  submitCodingExercise,
  updateCodingExercise,
} from './codingController.js';

const router = Router();

router.use(requireAuth, enforceStrictSessionTenant);

router.get('/status', asyncHandler(getSandboxStatus));
router.get('/', asyncHandler(listCodingExercises));
router.post(
  '/',
  requireMinimumRole('TEACHER'),
  requireWritableSubscription,
  requireFeature(ENTITLEMENT_KEYS.FEATURE_CODING_LABS),
  asyncHandler(createCodingExercise)
);
router.get('/:exerciseId', asyncHandler(getCodingExerciseById));
router.patch('/:exerciseId', requireMinimumRole('TEACHER'), asyncHandler(updateCodingExercise));
router.post('/:exerciseId/run', asyncHandler(runCodingExercise));
router.post('/:exerciseId/submit', asyncHandler(submitCodingExercise));

export default router;
