import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireMinimumRole, resolveTenantContext } from '../../middleware/tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { listAuditEvents } from './auditController.js';

const router = Router();

router.get(
  '/',
  requireAuth,
  resolveTenantContext,
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(listAuditEvents)
);

export default router;
