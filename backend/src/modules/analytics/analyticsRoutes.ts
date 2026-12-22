import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole } from '../../middleware/tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  exportAnalyticsCsv,
  getAnalyticsOverview,
  getCourseAnalytics,
  getStudentAnalytics,
} from './analyticsController.js';

const router = Router();

router.use(requireAuth, enforceStrictSessionTenant, requireMinimumRole('TENANT_ADMIN'));

router.get('/overview', asyncHandler(getAnalyticsOverview));
router.get('/courses', asyncHandler(getCourseAnalytics));
router.get('/students', asyncHandler(getStudentAnalytics));
router.get('/export.csv', asyncHandler(exportAnalyticsCsv));

export default router;
