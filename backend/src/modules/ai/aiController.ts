import { AiMessageRole, AiUsageStatus, CourseStatus } from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import { config } from '../../config/index.js';
import {
  getAiTutorProvider,
  listNeonAiGatewayModels,
} from '../../integrations/ai/aiTutorProvider.js';
import {
  assertCourseAndGradeAccess,
  assertLearnerOrStaff,
  isStaffRole,
} from '../../middleware/phase4Tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const aiChatSchema = z.object({
  message: z.string().min(1, 'Prompt message is required').max(2000).trim(),
  courseId: z.string().uuid().optional().nullable(),
  lessonId: z.string().uuid().optional().nullable(),
  conversationId: z.string().uuid().optional().nullable(),
});

function getUtcDayStart(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

async function getDailyUsageCounts(tenantId: string, userId: string) {
  const since = getUtcDayStart();
  const countableStatuses = [
    AiUsageStatus.COMPLETED,
    AiUsageStatus.UNCONFIGURED,
    AiUsageStatus.ERROR,
    AiUsageStatus.TIMEOUT,
  ];
  const [userUsedToday, tenantUsedToday] = await Promise.all([
    prisma.aiUsageRecord.count({
      where: {
        tenantId,
        userId,
        createdAt: { gte: since },
        status: { in: countableStatuses },
      },
    }),
    prisma.aiUsageRecord.count({
      where: {
        tenantId,
        createdAt: { gte: since },
        status: { in: countableStatuses },
      },
    }),
  ]);
  return { userUsedToday, tenantUsedToday };
}

export async function getAiTutorStatusHandler(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const tenantId = req.tenantId!;
  const userId = req.user!.id;

  const [settings, usage] = await Promise.all([
    prisma.tenantSettings.findUnique({
      where: { tenantId },
      select: { enableAiTutor: true },
    }),
    getDailyUsageCounts(tenantId, userId),
  ]);

  const providerStatus = getAiTutorProvider().getStatus();

  return sendSuccess(res, {
    ...providerStatus,
    enabledForTenant: Boolean(settings?.enableAiTutor),
    quota: {
      userUsedToday: usage.userUsedToday,
      dailyUserLimit: config.AI_DAILY_USER_LIMIT,
      tenantUsedToday: usage.tenantUsedToday,
      dailyTenantLimit: config.AI_DAILY_TENANT_LIMIT,
    },
  });
}

export async function listAiTutorModelsHandler(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const result = await listNeonAiGatewayModels();
  return sendSuccess(res, result);
}

export async function listMyAiConversations(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const conversations = await prisma.aiConversation.findMany({
    where: {
      tenantId: req.tenantId!,
      userId: req.user!.id,
    },
    orderBy: { updatedAt: 'desc' },
    take: 30,
    include: {
      course: { select: { id: true, title: true } },
      lesson: { select: { id: true, title: true } },
      _count: { select: { messages: true } },
    },
  });

  return sendSuccess(res, conversations);
}

export async function getMyAiConversation(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const { conversationId } = req.params;

  const conversation = await prisma.aiConversation.findUnique({
    where: { id: conversationId },
    include: {
      course: { select: { id: true, title: true } },
      lesson: { select: { id: true, title: true } },
      messages: { orderBy: { createdAt: 'asc' } },
    },
  });

  if (!conversation) {
    throw AppError.notFound('AI conversation not found');
  }

  if (conversation.tenantId !== req.tenantId || conversation.userId !== req.user!.id) {
    throw AppError.forbidden('You do not have access to this AI conversation');
  }

  return sendSuccess(res, conversation);
}

export async function deleteMyAiConversation(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const { conversationId } = req.params;

  const existing = await prisma.aiConversation.findUnique({
    where: { id: conversationId },
  });

  if (!existing) {
    throw AppError.notFound('AI conversation not found');
  }

  if (existing.tenantId !== req.tenantId || existing.userId !== req.user!.id) {
    throw AppError.forbidden('You do not have permission to delete this AI conversation');
  }

  await prisma.aiConversation.delete({ where: { id: existing.id } });

  return sendSuccess(res, { message: 'Conversation deleted successfully' });
}

export async function chatWithAiTutor(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const data = aiChatSchema.parse(req.body);

  const settings = await prisma.tenantSettings.findUnique({
    where: { tenantId },
    select: { enableAiTutor: true },
  });

  if (!settings?.enableAiTutor) {
    throw AppError.forbidden('AI Tutor is disabled for this organization');
  }

  let existingConversation: {
    id: string;
    courseId: string | null;
    lessonId: string | null;
    messages: Array<{ role: AiMessageRole; content: string }>;
  } | null = null;

  if (data.conversationId) {
    const conv = await prisma.aiConversation.findUnique({
      where: { id: data.conversationId },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
          take: 12,
          select: { role: true, content: true },
        },
      },
    });
    if (!conv) {
      throw AppError.notFound('Conversation not found');
    }
    if (conv.tenantId !== tenantId || conv.userId !== userId) {
      throw AppError.forbidden('You do not have access to this AI conversation');
    }
    existingConversation = conv;
  }

  // Authorize course/lesson context strictly BEFORE retrieval or AI call.
  // Never load quiz answer keys, private submissions, or other tenants' records.
  let authorizedCourseId: string | null = existingConversation?.courseId ?? null;
  let authorizedLessonId: string | null = existingConversation?.lessonId ?? null;
  let courseTitle: string | undefined;
  let lessonTitle: string | undefined;
  let lessonContext: string | undefined;

  if (data.lessonId) {
    const lesson = await prisma.lesson.findUnique({
      where: { id: data.lessonId },
      select: {
        id: true,
        title: true,
        textContent: true,
        section: {
          select: {
            course: {
              select: {
                id: true,
                tenantId: true,
                title: true,
                status: true,
                gradeId: true,
              },
            },
          },
        },
      },
    });

    if (!lesson) {
      throw AppError.notFound('Lesson not found');
    }

    const course = lesson.section.course;
    if (course.tenantId !== tenantId) {
      throw AppError.forbidden('Cross-tenant access denied');
    }

    const isStaff = isStaffRole(req.tenantRole);
    if (!isStaff) {
      if (course.status !== CourseStatus.PUBLISHED) {
        throw AppError.forbidden('This course is not published');
      }
      if (course.gradeId && course.gradeId !== req.membership?.gradeId) {
        throw AppError.forbidden('This lesson is not available for your grade level');
      }
    }

    authorizedCourseId = course.id;
    authorizedLessonId = lesson.id;
    courseTitle = course.title;
    lessonTitle = lesson.title;
    lessonContext = lesson.textContent ?? undefined;
  } else if (data.courseId) {
    const course = await assertCourseAndGradeAccess(data.courseId, req, {
      allowDraftForStaff: true,
    });
    authorizedCourseId = course.id;
    courseTitle = course.title;
  }

  // Enforce per-user and per-tenant daily quotas
  const provider = getAiTutorProvider();
  const providerStatus = provider.getStatus();
  const { userUsedToday, tenantUsedToday } = await getDailyUsageCounts(tenantId, userId);

  if (
    userUsedToday >= config.AI_DAILY_USER_LIMIT ||
    tenantUsedToday >= config.AI_DAILY_TENANT_LIMIT
  ) {
    await prisma.aiUsageRecord.create({
      data: {
        tenantId,
        userId,
        conversationId: existingConversation?.id ?? null,
        provider: providerStatus.provider,
        model: providerStatus.model,
        status: AiUsageStatus.QUOTA_EXCEEDED,
        errorMessage: 'Daily AI tutor quota exceeded',
      },
    });
    throw new AppError('Daily AI tutor usage quota exceeded', 429, 'RATE_LIMITED');
  }

  const history = (existingConversation?.messages || [])
    .filter((m) => m.role === AiMessageRole.USER || m.role === AiMessageRole.ASSISTANT)
    .map((m) => ({
      role: (m.role === AiMessageRole.USER ? 'user' : 'assistant') as 'user' | 'assistant',
      content: m.content,
    }));

  const genResult = await provider.generateLessonResponse({
    tenantId,
    userId,
    courseTitle,
    lessonTitle,
    lessonContext,
    history,
    userMessage: data.message,
  });

  if (!genResult.configured || genResult.status === 'UNCONFIGURED') {
    await prisma.aiUsageRecord.create({
      data: {
        tenantId,
        userId,
        conversationId: existingConversation?.id ?? null,
        provider: genResult.provider,
        model: null,
        status: AiUsageStatus.UNCONFIGURED,
        promptTokens: null,
        completionTokens: null,
        totalTokens: null,
        latencyMs: genResult.latencyMs,
        errorMessage: genResult.errorMessage ?? 'AI provider unconfigured',
      },
    });

    throw AppError.serviceUnavailable(
      providerStatus.statusMessage,
      'AI_PROVIDER_UNCONFIGURED',
      {
        configured: false,
        provider: genResult.provider,
        model: null,
        usage: null,
      }
    );
  }

  if (genResult.status !== 'COMPLETED' || !genResult.reply) {
    const statusMap = {
      RATE_LIMITED: AiUsageStatus.RATE_LIMITED,
      TIMEOUT: AiUsageStatus.TIMEOUT,
      ERROR: AiUsageStatus.ERROR,
    } as const;

    await prisma.aiUsageRecord.create({
      data: {
        tenantId,
        userId,
        conversationId: existingConversation?.id ?? null,
        provider: genResult.provider,
        model: genResult.model,
        status: statusMap[genResult.status === 'RATE_LIMITED' ? 'RATE_LIMITED' : genResult.status === 'TIMEOUT' ? 'TIMEOUT' : 'ERROR'],
        latencyMs: genResult.latencyMs,
        errorMessage: genResult.errorMessage ?? 'AI request failed',
      },
    });

    if (genResult.status === 'RATE_LIMITED') {
      throw AppError.rateLimited(genResult.errorMessage || 'AI provider rate limit reached');
    }
    throw AppError.serviceUnavailable(
      genResult.errorMessage || 'AI Tutor provider is currently unavailable'
    );
  }

  const saved = await prisma.$transaction(async (tx) => {
    const conv = existingConversation
      ? await tx.aiConversation.update({
          where: { id: existingConversation.id },
          data: { updatedAt: new Date() },
        })
      : await tx.aiConversation.create({
          data: {
            tenantId,
            userId,
            courseId: authorizedCourseId,
            lessonId: authorizedLessonId,
            title: lessonTitle || courseTitle || data.message.slice(0, 60),
          },
        });

    await tx.aiMessage.create({
      data: {
        tenantId,
        conversationId: conv.id,
        role: AiMessageRole.USER,
        content: data.message,
      },
    });

    const assistantMsg = await tx.aiMessage.create({
      data: {
        tenantId,
        conversationId: conv.id,
        role: AiMessageRole.ASSISTANT,
        content: genResult.reply!,
        isUnconfiguredFallback: false,
      },
    });

    await tx.aiUsageRecord.create({
      data: {
        tenantId,
        userId,
        conversationId: conv.id,
        provider: genResult.provider,
        model: genResult.model,
        status: AiUsageStatus.COMPLETED,
        promptTokens: genResult.usage?.promptTokens ?? null,
        completionTokens: genResult.usage?.completionTokens ?? null,
        totalTokens: genResult.usage?.totalTokens ?? null,
        latencyMs: genResult.latencyMs,
      },
    });

    return { conv, assistantMsg };
  });

  await createAuditEvent({
    tenantId,
    userId,
    action: 'AI_TUTOR_INTERACTION',
    entityType: 'AiConversation',
    entityId: saved.conv.id,
    metadata: {
      provider: genResult.provider,
      model: genResult.model,
      totalTokens: genResult.usage?.totalTokens ?? null,
    },
    ipAddress: req.ip,
  });

  return sendSuccess(res, {
    conversationId: saved.conv.id,
    message: saved.assistantMsg,
    reply: genResult.reply,
    provider: genResult.provider,
    model: genResult.model,
    usage: genResult.usage,
    aiGenerated: true,
  });
}
