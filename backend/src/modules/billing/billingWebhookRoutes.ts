import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { receiveBillingWebhook } from './billingController.js';

const router = Router();

// Unauthenticated by design: authenticity comes from provider signature verification over the raw body.
router.post('/', asyncHandler(receiveBillingWebhook));

export default router;
