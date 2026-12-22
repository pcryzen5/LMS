import { Router } from 'express';
// import { requireAuth } from '../../middleware/auth.js';
// import { resolveTenantContext } from '../../middleware/tenancy.js'
// import { resolveTenantContext } from '../../middleware/tenancy.js'
import { asyncHandler } from '../../utils/asyncHandler.js';
import { handleCloudflareWebhook } from './webhookController.js';

const router = Router();

// Cloudflare Stream webhook endpoint
router.post('/',
  // No auth required; Cloudflare will send signed request.
  // Use raw body middleware to capture payload (added in app.ts).
  asyncHandler(handleCloudflareWebhook)
);

export default router;