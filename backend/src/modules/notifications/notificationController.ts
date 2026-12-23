import { NotificationChannel, NotificationType, TenantRole } from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import { config } from '../../config/index.js';
import {
  isNeonRealtimeConfigured,
  sealMyNotificationsQuery,
} from '../../integrations/neon/realtimeClient.js';
import { createAuditEvent } from '../../services/auditService.js';
import { createTenantNotificationsBatch } from '../../services/notificationService.js';
import {
  assertTeacherCanAccessCourse,
  getTeacherAuthorizedStudentIds,
} from '../../services/teacherScopeService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const listNotificationsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unreadOnly: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

const updatePreferencesSchema = z.object({
  inAppEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  assessmentAlerts: z.boolean().optional(),
  certificateAlerts: z.boolean().optional(),
});

const createAnnouncementSchema = z.object({
  title: z.string().min(2).max(160).trim(),
  message: z.string().min(2).max(2000).trim(),
  channel: z.enum(['IN_APP', 'EMAIL', 'BOTH']).default('IN_APP'),
  gradeId: z.string().uuid().optional().nullable(),
  courseId: z.string().uuid().optional().nullable(),
  linkUrl: z.string().max(300).optional().nullable(),
  dedupeKey: z.string().min(1).max(128).optional(),
});

export async function listMyNotifications(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const { page, limit, unreadOnly } = listNotificationsSchema.parse(req.query);
  const skip = (page - 1) * limit;

  const where = {
    tenantId,
    userId,
    ...(unreadOnly ? { isRead: false } : {}),
  };

  const [countRows, notifications] = await Promise.all([
    prisma.$queryRaw<Array<{ total: number; unread_count: number }>>`
      SELECT
        count(*) FILTER (WHERE (${unreadOnly}::boolean = false OR "isRead" = false))::int AS total,
        count(*) FILTER (WHERE "isRead" = false)::int AS unread_count
      FROM notifications
      WHERE "tenantId" = ${tenantId} AND "userId" = ${userId}
    `,
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
  ]);
  const total = countRows[0]?.total ?? 0;
  const unreadCount = countRows[0]?.unread_count ?? 0;

  return sendSuccess(res, {
    notifications,
    unreadCount,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
}

export async function markNotificationRead(req: Request, res: Response): Promise<Response> {
  const { notificationId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;

  const notification = await prisma.notification.findUnique({
    where: { id: notificationId },
  });

  if (!notification) {
    throw AppError.notFound('Notification not found');
  }

  if (notification.tenantId !== tenantId || notification.userId !== userId) {
    throw AppError.forbidden('You do not have access to this notification');
  }

  const updated = notification.isRead
    ? notification
    : await prisma.notification.update({
        where: { id: notification.id },
        data: { isRead: true, readAt: new Date() },
      });

  return sendSuccess(res, updated);
}

export async function markAllNotificationsRead(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const userId = req.user!.id;

  const result = await prisma.notification.updateMany({
    where: { tenantId, userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });

  return sendSuccess(res, { updatedCount: result.count });
}

export async function getMyNotificationPreferences(
  req: Request,
  res: Response
): Promise<Response> {
  const tenantId = req.tenantId!;
  const userId = req.user!.id;

  const pref = await prisma.notificationPreference.findUnique({
    where: {
      tenantId_userId: { tenantId, userId },
    },
  });

  return sendSuccess(
    res,
    pref ?? {
      tenantId,
      userId,
      inAppEnabled: true,
      emailEnabled: true,
      assessmentAlerts: true,
      certificateAlerts: true,
    }
  );
}

export async function updateMyNotificationPreferences(
  req: Request,
  res: Response
): Promise<Response> {
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const data = updatePreferencesSchema.parse(req.body);

  const updated = await prisma.notificationPreference.upsert({
    where: {
      tenantId_userId: { tenantId, userId },
    },
    update: {
      ...(data.inAppEnabled !== undefined ? { inAppEnabled: data.inAppEnabled } : {}),
      ...(data.emailEnabled !== undefined ? { emailEnabled: data.emailEnabled } : {}),
      ...(data.assessmentAlerts !== undefined ? { assessmentAlerts: data.assessmentAlerts } : {}),
      ...(data.certificateAlerts !== undefined
        ? { certificateAlerts: data.certificateAlerts }
        : {}),
    },
    create: {
      tenantId,
      userId,
      inAppEnabled: data.inAppEnabled ?? true,
      emailEnabled: data.emailEnabled ?? true,
      assessmentAlerts: data.assessmentAlerts ?? true,
      certificateAlerts: data.certificateAlerts ?? true,
    },
  });

  return sendSuccess(res, updated);
}

export async function sendTenantAnnouncement(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const data = createAnnouncementSchema.parse(req.body);

  let targetUserIds: string[] = [];

  if (data.courseId) {
    const course = await prisma.course.findUnique({
      where: { id: data.courseId },
      select: { id: true, tenantId: true, authorId: true, classId: true, subjectId: true },
    });
    if (!course) {
      throw AppError.notFound('Course not found');
    }
    if (course.tenantId !== tenantId) {
      throw AppError.forbidden('Cross-tenant access denied');
    }
    if (req.tenantRole === TenantRole.TEACHER) {
      await assertTeacherCanAccessCourse(tenantId, req.user!.id, course);
    }

    const enrollments = await prisma.enrollment.findMany({
      where: { tenantId, courseId: course.id, status: { in: ['ACTIVE', 'COMPLETED'] } },
      select: { userId: true },
    });
    targetUserIds = enrollments.map((e) => e.userId);
  } else {
    if (data.gradeId) {
      const grade = await prisma.gradeLevel.findFirst({
        where: { id: data.gradeId, tenantId },
      });
      if (!grade) {
        throw AppError.badRequest('Specified grade was not found in this organization');
      }
    }

    const teacherStudentSet =
      req.tenantRole === TenantRole.TEACHER
        ? await getTeacherAuthorizedStudentIds(tenantId, req.user!.id)
        : null;

    const members = await prisma.tenantMembership.findMany({
      where: {
        tenantId,
        isActive: true,
        role: TenantRole.STUDENT,
        ...(data.gradeId ? { gradeId: data.gradeId } : {}),
        ...(teacherStudentSet ? { userId: { in: Array.from(teacherStudentSet) } } : {}),
      },
      select: { userId: true },
      take: 500,
    });
    targetUserIds = members.map((m) => m.userId);
  }

  const { createdCount, skippedDuplicates } = await createTenantNotificationsBatch({
    tenantId,
    userIds: targetUserIds,
    type: NotificationType.ANNOUNCEMENT,
    channel: data.channel as NotificationChannel,
    title: data.title,
    message: data.message,
    linkUrl: data.linkUrl ?? null,
    dedupeKey: data.dedupeKey ?? null,
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'ANNOUNCEMENT_DISPATCHED',
    entityType: 'Notification',
    metadata: {
      title: data.title,
      channel: data.channel,
      recipientCount: targetUserIds.length,
      createdCount,
      skippedDuplicates,
    },
    ipAddress: req.ip,
  });

  return sendSuccess(
    res,
    {
      recipientCount: targetUserIds.length,
      createdCount,
      skippedDuplicates,
    },
    201
  );
}

export async function getLiveNotificationsSealedQuery(
  req: Request,
  res: Response
): Promise<Response> {
  if (!isNeonRealtimeConfigured()) {
    throw AppError.serviceUnavailable(
      'Neon Realtime is not configured. Run `neon login` and `neon deploy` to provision NEON_REALTIME_URL and NEON_REALTIME_SECRET.',
      'REALTIME_UNCONFIGURED'
    );
  }

  const sealedQuery = await sealMyNotificationsQuery(req.tenantId!, req.user!.id);
  return sendSuccess(res, {
    sealedQuery,
    realtimeUrl: config.NEON_REALTIME_URL,
  });
}
