import { ENTITLEMENT_KEYS, requireFeature } from '../../services/billing/entitlementService.js';
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { aiLimiter } from '../../middleware/rateLimiter.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  chatWithAiTutor,
  deleteMyAiConversation,
  getAiTutorStatusHandler,
  getMyAiConversation,
  listAiTutorModelsHandler,
  listMyAiConversations,
} from './aiController.js';

const router = Router();

router.use(requireAuth, enforceStrictSessionTenant);

router.get('/status', asyncHandler(getAiTutorStatusHandler));
router.get('/models', asyncHandler(listAiTutorModelsHandler));
router.get('/conversations', asyncHandler(listMyAiConversations));
router.get('/conversations/:conversationId', asyncHandler(getMyAiConversation));
router.delete('/conversations/:conversationId', asyncHandler(deleteMyAiConversation));
router.post(
  '/chat',
  aiLimiter,
  requireFeature(ENTITLEMENT_KEYS.FEATURE_AI_TUTOR),
  asyncHandler(chatWithAiTutor)
);

export default router;
