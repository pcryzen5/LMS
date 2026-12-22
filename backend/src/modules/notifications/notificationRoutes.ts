import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole } from '../../middleware/tenancy.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  getLiveNotificationsSealedQuery,
  getMyNotificationPreferences,
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  sendTenantAnnouncement,
  updateMyNotificationPreferences,
} from './notificationController.js';

const router = Router();

router.use(requireAuth, enforceStrictSessionTenant);

router.get('/', asyncHandler(listMyNotifications));
router.post('/live', asyncHandler(getLiveNotificationsSealedQuery));
router.post('/read-all', asyncHandler(markAllNotificationsRead));
router.patch('/:notificationId/read', asyncHandler(markNotificationRead));
router.get('/preferences', asyncHandler(getMyNotificationPreferences));
router.patch('/preferences', asyncHandler(updateMyNotificationPreferences));
router.post('/announcements', requireMinimumRole('TEACHER'), asyncHandler(sendTenantAnnouncement));

export default router;
