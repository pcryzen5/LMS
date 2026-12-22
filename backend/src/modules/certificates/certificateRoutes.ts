import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole } from '../../middleware/tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  getCourseEligibility,
  issueCourseCertificate,
  listMyCertificates,
  listTenantCertificates,
  revokeCertificate,
  verifyCertificatePublic,
} from './certificateController.js';

const router = Router();

// Public minimal verification route (no internal IDs, emails, or tenant IDs returned)
router.get('/verify/:verificationCode', asyncHandler(verifyCertificatePublic));

// Authenticated & strictly session-tenant-isolated routes
router.use(requireAuth, enforceStrictSessionTenant);

router.get('/my', asyncHandler(listMyCertificates));
router.get('/', requireMinimumRole('TEACHER'), asyncHandler(listTenantCertificates));
router.get('/courses/:courseId/eligibility', asyncHandler(getCourseEligibility));
router.post('/courses/:courseId/issue', asyncHandler(issueCourseCertificate));
router.patch(
  '/:certificateId/revoke',
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(revokeCertificate)
);

export default router;
