import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole } from '../../middleware/tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { createCheckout, getMySubscription, listPublicPlans } from './billingController.js';

const router = Router();

router.get('/plans', requireAuth, asyncHandler(listPublicPlans));
router.get(
  '/subscription',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(getMySubscription)
);
router.post(
  '/checkout',
  requireAuth,
  enforceStrictSessionTenant,
  requireMinimumRole('TENANT_OWNER'),
  asyncHandler(createCheckout)
);

export default router;
