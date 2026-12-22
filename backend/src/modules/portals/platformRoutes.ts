import { Router } from 'express';
import { requireAuth, requirePlatformAdmin } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  assignTenantSubscription,
  createPlatformPlan,
  listBillingEvents,
  listPlatformPlans,
  listPlatformSubscriptions,
  updatePlatformPlan,
} from '../billing/platformBillingController.js';
import {
  getNeonFunctionStatus,
  getPlatformOverview,
  listPlatformTenants,
  listPlatformUsers,
  updatePlatformTenantStatus,
} from './platformPortalController.js';

const router = Router();

router.use(requireAuth, requirePlatformAdmin);

router.get('/overview', asyncHandler(getPlatformOverview));
router.get('/neon-function', asyncHandler(getNeonFunctionStatus));
router.get('/users', asyncHandler(listPlatformUsers));
router.get('/tenants', asyncHandler(listPlatformTenants));
router.patch('/tenants/:tenantId/status', asyncHandler(updatePlatformTenantStatus));

router.get('/plans', asyncHandler(listPlatformPlans));
router.post('/plans', asyncHandler(createPlatformPlan));
router.patch('/plans/:planId', asyncHandler(updatePlatformPlan));
router.get('/subscriptions', asyncHandler(listPlatformSubscriptions));
router.put('/tenants/:tenantId/subscription', asyncHandler(assignTenantSubscription));
router.get('/billing-events', asyncHandler(listBillingEvents));

export default router;
