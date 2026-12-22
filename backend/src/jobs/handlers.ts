import { NotificationChannel, NotificationType, Prisma } from '@prisma/client';
import { createAuditEvent } from '../services/auditService.js';
import { createTenantNotification } from '../services/notificationService.js';
import { registerJobHandler } from './queueManager.js';

let handlersRegistered = false;

export function registerPhase4JobHandlers(): void {
  if (handlersRegistered) return;
  handlersRegistered = true;

  registerJobHandler('certificates', 'CERTIFICATE_ISSUED', async (ctx) => {
    const userId = typeof ctx.payload.userId === 'string' ? ctx.payload.userId : undefined;
    const verificationCode =
      typeof ctx.payload.verificationCode === 'string' ? ctx.payload.verificationCode : null;
    const courseId = typeof ctx.payload.courseId === 'string' ? ctx.payload.courseId : null;

    await createAuditEvent({
      tenantId: ctx.tenantId,
      userId,
      action: 'CERTIFICATE_ISSUED_ASYNC_PROCESSED',
      entityType: 'Certificate',
      entityId: typeof ctx.payload.certificateId === 'string' ? ctx.payload.certificateId : undefined,
      metadata: {
        verificationCode,
        courseId,
        outboxJobId: ctx.id,
      } satisfies Prisma.InputJsonValue,
    });

    if (userId) {
      await createTenantNotification({
        tenantId: ctx.tenantId,
        userId,
        type: NotificationType.CERTIFICATE_ISSUED,
        channel: NotificationChannel.BOTH,
        title: 'Course Certificate Issued',
        message: `Congratulations! Your verified certificate (${verificationCode || 'ready'}) has been issued.`,
        linkUrl: '/certificates',
        dedupeKey: `cert-notif-${ctx.idempotencyKey}`,
      });
    }
  });

  registerJobHandler('assessments', 'QUIZ_GRADED', async (ctx) => {
    const userId = typeof ctx.payload.userId === 'string' ? ctx.payload.userId : undefined;
    const quizId = typeof ctx.payload.quizId === 'string' ? ctx.payload.quizId : null;
    const scorePercent =
      typeof ctx.payload.scorePercent === 'number' ? ctx.payload.scorePercent : null;
    const passed = typeof ctx.payload.passed === 'boolean' ? ctx.payload.passed : null;

    await createAuditEvent({
      tenantId: ctx.tenantId,
      userId,
      action: 'QUIZ_GRADED_ASYNC_PROCESSED',
      entityType: 'QuizAttempt',
      entityId: typeof ctx.payload.attemptId === 'string' ? ctx.payload.attemptId : undefined,
      metadata: {
        quizId,
        scorePercent,
        passed,
        outboxJobId: ctx.id,
      } satisfies Prisma.InputJsonValue,
    });

    if (userId && quizId && ctx.payload.resultsReleased !== false) {
      await createTenantNotification({
        tenantId: ctx.tenantId,
        userId,
        type: NotificationType.ASSESSMENT_GRADED,
        channel: NotificationChannel.IN_APP,
        title: 'Quiz Attempt Graded',
        message: `Your quiz submission was graded${scorePercent !== null ? ` (${scorePercent}%)` : ''}.`,
        linkUrl: `/quizzes/${quizId}`,
        dedupeKey: `quiz-notif-${ctx.idempotencyKey}`,
      });
    }
  });

  registerJobHandler('assessments', 'ASSIGNMENT_GRADED', async (ctx) => {
    const studentUserId =
      typeof ctx.payload.studentUserId === 'string' ? ctx.payload.studentUserId : null;
    const assignmentId =
      typeof ctx.payload.assignmentId === 'string' ? ctx.payload.assignmentId : null;
    const score = typeof ctx.payload.score === 'number' ? ctx.payload.score : null;

    await createAuditEvent({
      tenantId: ctx.tenantId,
      userId: typeof ctx.payload.graderId === 'string' ? ctx.payload.graderId : undefined,
      action: 'ASSIGNMENT_GRADED_ASYNC_PROCESSED',
      entityType: 'AssignmentSubmission',
      entityId: typeof ctx.payload.submissionId === 'string' ? ctx.payload.submissionId : undefined,
      metadata: {
        assignmentId,
        studentUserId,
        score,
        outboxJobId: ctx.id,
      } satisfies Prisma.InputJsonValue,
    });

    if (studentUserId && assignmentId) {
      await createTenantNotification({
        tenantId: ctx.tenantId,
        userId: studentUserId,
        type: NotificationType.ASSESSMENT_GRADED,
        channel: NotificationChannel.BOTH,
        title: 'Assignment Graded',
        message: `Your practical assignment submission was graded${score !== null ? ` (Score: ${score})` : ''}.`,
        linkUrl: `/assignments/${assignmentId}`,
        dedupeKey: `assign-notif-${ctx.idempotencyKey}`,
      });
    }
  });
}
