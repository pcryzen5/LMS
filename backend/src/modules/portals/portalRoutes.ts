import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole, requireTenantRole } from '../../middleware/tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { getStudentScopedProfile } from '../classes/classController.js';
import {
  createGuardianLink,
  getLinkedStudentSummaryForGuardian,
  listGuardianLinks,
  listLinkedStudentsForGuardian,
  updateGuardianLink,
} from './guardianController.js';
import { getTeacherOverview } from './teacherPortalController.js';

const router = Router();

router.use(requireAuth, enforceStrictSessionTenant);

// Teacher Portal (strictly scoped to assigned classes/subjects for TEACHER)
router.get('/teacher/overview', requireMinimumRole('TEACHER'), asyncHandler(getTeacherOverview));
router.get(
  '/teacher/students/:studentUserId',
  requireMinimumRole('TEACHER'),
  asyncHandler(getStudentScopedProfile)
);

// Guardian Portal (verified & consented links only)
router.get(
  '/guardian/students',
  requireTenantRole('PARENT_GUARDIAN'),
  asyncHandler(listLinkedStudentsForGuardian)
);
router.get(
  '/guardian/students/:studentId',
  requireTenantRole('PARENT_GUARDIAN'),
  asyncHandler(getLinkedStudentSummaryForGuardian)
);

// Tenant Owner & Tenant Admin Guardian Link Management
router.get(
  '/guardian/links',
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(listGuardianLinks)
);
router.post(
  '/guardian/links',
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(createGuardianLink)
);
router.patch(
  '/guardian/links/:linkId',
  requireMinimumRole('TENANT_ADMIN'),
  asyncHandler(updateGuardianLink)
);

export default router;
