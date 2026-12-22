import {
  Notification,
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationType,
} from '@prisma/client';
import { sendNotificationEmail } from '../integrations/email/index.js';
import { logger } from '../utils/logger.js';
import { prisma } from '../utils/prisma.js';

export interface CreateNotificationInput {
  tenantId: string;
  userId: string;
  type: NotificationType;
  channel?: NotificationChannel;
  title: string;
  message: string;
  linkUrl?: string | null;
  dedupeKey?: string | null;
}

export interface CreateNotificationResult {
  notification: Notification | null;
  deduplicated: boolean;
  skippedByPreference: boolean;
}

export async function createTenantNotification(
  input: CreateNotificationInput
): Promise<CreateNotificationResult> {
  const pref = await prisma.notificationPreference.findUnique({
    where: {
      tenantId_userId: {
        tenantId: input.tenantId,
        userId: input.userId,
      },
    },
  });

  if (pref) {
    if (
      (input.type === NotificationType.ASSESSMENT_GRADED && !pref.assessmentAlerts) ||
      (input.type === NotificationType.CERTIFICATE_ISSUED && !pref.certificateAlerts)
    ) {
      return { notification: null, deduplicated: false, skippedByPreference: true };
    }
    if (!pref.inAppEnabled && !pref.emailEnabled) {
      return { notification: null, deduplicated: false, skippedByPreference: true };
    }
  }

  if (input.dedupeKey) {
    const existing = await prisma.notification.findUnique({
      where: {
        tenantId_userId_dedupeKey: {
          tenantId: input.tenantId,
          userId: input.userId,
          dedupeKey: input.dedupeKey,
        },
      },
    });
    if (existing) {
      return { notification: existing, deduplicated: true, skippedByPreference: false };
    }
  }

  const requestedChannel = input.channel ?? NotificationChannel.IN_APP;
  const shouldEmail =
    (requestedChannel === NotificationChannel.EMAIL ||
      requestedChannel === NotificationChannel.BOTH) &&
    (pref ? pref.emailEnabled : true);

  let emailStatus: NotificationDeliveryStatus = NotificationDeliveryStatus.NOT_APPLICABLE;
  let emailError: string | null = null;

  if (shouldEmail) {
    const user = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { email: true, isActive: true },
    });
    if (user && user.isActive) {
      try {
        const res = await sendNotificationEmail(user.email, input.title, input.message);
        if (res.deliveredLive) {
          emailStatus = NotificationDeliveryStatus.SENT;
        } else if (res.loggedLocally) {
          emailStatus = NotificationDeliveryStatus.LOGGED_LOCAL;
        } else {
          emailStatus = NotificationDeliveryStatus.FAILED;
        }
      } catch (err) {
        emailStatus = NotificationDeliveryStatus.FAILED;
        emailError = err instanceof Error ? err.message.slice(0, 300) : 'Email dispatch failed';
        logger.warn('Notification email dispatch failed', {
          tenantId: input.tenantId,
          userId: input.userId,
          error: emailError,
        });
      }
    }
  }

  try {
    const created = await prisma.notification.create({
      data: {
        tenantId: input.tenantId,
        userId: input.userId,
        type: input.type,
        channel: requestedChannel,
        title: input.title,
        message: input.message,
        linkUrl: input.linkUrl ?? null,
        dedupeKey: input.dedupeKey ?? null,
        emailDeliveryStatus: emailStatus,
        emailError,
      },
    });
    return { notification: created, deduplicated: false, skippedByPreference: false };
  } catch (err) {
    if (
      input.dedupeKey &&
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code: unknown }).code === 'P2002'
    ) {
      const existing = await prisma.notification.findUnique({
        where: {
          tenantId_userId_dedupeKey: {
            tenantId: input.tenantId,
            userId: input.userId,
            dedupeKey: input.dedupeKey,
          },
        },
      });
      if (existing) {
        return { notification: existing, deduplicated: true, skippedByPreference: false };
      }
    }
    throw err;
  }
}

export interface BatchAnnouncementInput {
  tenantId: string;
  userIds: string[];
  type: NotificationType;
  channel?: NotificationChannel;
  title: string;
  message: string;
  linkUrl?: string | null;
  dedupeKey?: string | null;
}

export interface BatchNotificationResult {
  createdCount: number;
  skippedDuplicates: number;
  skippedByPreference: number;
}

const EMAIL_BATCH_CONCURRENCY = 10;

/**
 * Batch-create identical notifications (e.g., announcements) across many recipients
 * using batched preference lookup, application-side dedupe lookup, and a single createMany.
 */
export async function createTenantNotificationsBatch(
  input: BatchAnnouncementInput
): Promise<BatchNotificationResult> {
  const uniqueUserIds = Array.from(new Set(input.userIds));
  if (uniqueUserIds.length === 0) {
    return { createdCount: 0, skippedDuplicates: 0, skippedByPreference: 0 };
  }

  const requestedChannel = input.channel ?? NotificationChannel.IN_APP;
  const channelWantsEmail =
    requestedChannel === NotificationChannel.EMAIL ||
    requestedChannel === NotificationChannel.BOTH;

  const [prefs, existingDupes, emailUsers] = await Promise.all([
    prisma.notificationPreference.findMany({
      where: {
        tenantId: input.tenantId,
        userId: { in: uniqueUserIds },
      },
    }),
    input.dedupeKey
      ? prisma.notification.findMany({
          where: {
            tenantId: input.tenantId,
            userId: { in: uniqueUserIds },
            dedupeKey: input.dedupeKey,
          },
          select: { userId: true },
        })
      : Promise.resolve([]),
    channelWantsEmail
      ? prisma.user.findMany({
          where: { id: { in: uniqueUserIds }, isActive: true },
          select: { id: true, email: true },
        })
      : Promise.resolve([]),
  ]);

  const prefByUser = new Map(prefs.map((p) => [p.userId, p]));
  const dupeUserIds = new Set(existingDupes.map((d) => d.userId));
  const emailByUser = new Map(emailUsers.map((u) => [u.id, u.email]));

  let skippedByPreference = 0;
  let skippedDuplicates = 0;
  const eligibleUserIds: string[] = [];

  for (const userId of uniqueUserIds) {
    const pref = prefByUser.get(userId);
    if (pref) {
      if (
        (input.type === NotificationType.ASSESSMENT_GRADED && !pref.assessmentAlerts) ||
        (input.type === NotificationType.CERTIFICATE_ISSUED && !pref.certificateAlerts)
      ) {
        skippedByPreference += 1;
        continue;
      }
      if (!pref.inAppEnabled && !pref.emailEnabled) {
        skippedByPreference += 1;
        continue;
      }
    }
    if (input.dedupeKey && dupeUserIds.has(userId)) {
      skippedDuplicates += 1;
      continue;
    }
    eligibleUserIds.push(userId);
  }

  if (eligibleUserIds.length === 0) {
    return { createdCount: 0, skippedDuplicates, skippedByPreference };
  }

  const emailStatusByUser = new Map<
    string,
    { status: NotificationDeliveryStatus; error: string | null }
  >();

  if (channelWantsEmail) {
    const usersToEmail = eligibleUserIds.filter((userId) => {
      const pref = prefByUser.get(userId);
      const allowsEmail = pref ? pref.emailEnabled : true;
      return allowsEmail && emailByUser.has(userId);
    });

    for (let i = 0; i < usersToEmail.length; i += EMAIL_BATCH_CONCURRENCY) {
      const chunk = usersToEmail.slice(i, i + EMAIL_BATCH_CONCURRENCY);
      await Promise.all(
        chunk.map(async (userId) => {
          const email = emailByUser.get(userId)!;
          try {
            const res = await sendNotificationEmail(email, input.title, input.message);
            if (res.deliveredLive) {
              emailStatusByUser.set(userId, {
                status: NotificationDeliveryStatus.SENT,
                error: null,
              });
            } else if (res.loggedLocally) {
              emailStatusByUser.set(userId, {
                status: NotificationDeliveryStatus.LOGGED_LOCAL,
                error: null,
              });
            } else {
              emailStatusByUser.set(userId, {
                status: NotificationDeliveryStatus.FAILED,
                error: null,
              });
            }
          } catch (err) {
            const emailError =
              err instanceof Error ? err.message.slice(0, 300) : 'Email dispatch failed';
            logger.warn('Notification email dispatch failed', {
              tenantId: input.tenantId,
              userId,
              error: emailError,
            });
            emailStatusByUser.set(userId, {
              status: NotificationDeliveryStatus.FAILED,
              error: emailError,
            });
          }
        })
      );
    }
  }

  const createResult = await prisma.notification.createMany({
    data: eligibleUserIds.map((userId) => {
      const mail = emailStatusByUser.get(userId);
      return {
        tenantId: input.tenantId,
        userId,
        type: input.type,
        channel: requestedChannel,
        title: input.title,
        message: input.message,
        linkUrl: input.linkUrl ?? null,
        dedupeKey: input.dedupeKey ?? null,
        emailDeliveryStatus: mail?.status ?? NotificationDeliveryStatus.NOT_APPLICABLE,
        emailError: mail?.error ?? null,
      };
    }),
    skipDuplicates: true,
  });

  const concurrentDupes = Math.max(0, eligibleUserIds.length - createResult.count);
  return {
    createdCount: createResult.count,
    skippedDuplicates: skippedDuplicates + concurrentDupes,
    skippedByPreference,
  };
}
