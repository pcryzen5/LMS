import {
  AssessmentStatus,
  EnrollmentStatus,
  Prisma,
  QuestionType,
  QuizAttemptStatus,
  TenantRole,
} from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import { enqueueOutboxJob, scheduleOutboxDrain } from '../../jobs/queueManager.js';
import {
  assertAssessmentGradeAndTenantAccess,
  assertCourseAndGradeAccess,
  assertLearnerOrStaff,
  isStaffRole,
} from '../../middleware/phase4Tenancy.js';
import { assertCoordinatorGradeScope } from '../../middleware/tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import { recordQuizCompletionGamification } from '../../services/gamificationService.js';
import {
  assertTeacherCanAccessCourse,
  buildTeacherCourseWhere,
  getTeacherAssignedScope,
} from '../../services/teacherScopeService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const questionOptionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
});

const createQuestionSchema = z.object({
  type: z.enum(['MULTIPLE_CHOICE', 'TRUE_FALSE', 'SHORT_ANSWER']),
  prompt: z.string().min(2).trim(),
  explanation: z.string().optional().nullable(),
  points: z.coerce.number().int().min(1).max(100).default(1),
  orderIndex: z.coerce.number().int().default(0),
  options: z.array(questionOptionSchema).optional().nullable(),
  correctAnswer: z.string().min(1).trim(),
});

const updateQuestionSchema = createQuestionSchema.partial();

const createQuizSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid().optional().nullable(),
  gradeId: z.string().uuid().optional().nullable(),
  title: z.string().min(2).max(200).trim(),
  description: z.string().optional().nullable(),
  instructions: z.string().optional().nullable(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('DRAFT'),
  timeLimitMinutes: z.coerce.number().int().min(1).max(300).optional().nullable(),
  maxAttempts: z.coerce.number().int().min(1).max(20).default(1),
  passingScorePercent: z.coerce.number().int().min(0).max(100).default(60),
  releaseResultsImmediately: z.boolean().default(true),
  availableFrom: z.string().datetime().optional().nullable(),
  availableUntil: z.string().datetime().optional().nullable(),
  questions: z.array(createQuestionSchema).optional().default([]),
});

const updateQuizSchema = z.object({
  title: z.string().min(2).max(200).trim().optional(),
  description: z.string().optional().nullable(),
  instructions: z.string().optional().nullable(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  timeLimitMinutes: z.coerce.number().int().min(1).max(300).optional().nullable(),
  maxAttempts: z.coerce.number().int().min(1).max(20).optional(),
  passingScorePercent: z.coerce.number().int().min(0).max(100).optional(),
  releaseResultsImmediately: z.boolean().optional(),
  availableFrom: z.string().datetime().optional().nullable(),
  availableUntil: z.string().datetime().optional().nullable(),
});

const submitAttemptSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        response: z.string().max(4000),
      })
    )
    .default([]),
  idempotencyKey: z.string().min(1).max(128).optional(),
});

const checkAnswerSchema = z.object({
  questionId: z.string().uuid(),
  response: z.string().max(4000),
});

const manualGradeAttemptSchema = z.object({
  scoreEarned: z.coerce.number().min(0).optional(),
  teacherFeedback: z.string().max(4000).optional().nullable(),
  resultsReleased: z.boolean().default(true),
});

function sanitizeAttemptForStudent(attempt: {
  id: string;
  quizId: string;
  userId: string;
  attemptNumber: number;
  status: QuizAttemptStatus;
  startedAt: Date;
  expiresAt: Date | null;
  submittedAt: Date | null;
  scoreEarned: number | null;
  maxScore: number | null;
  scorePercent: number | null;
  passed: boolean | null;
  teacherFeedback: string | null;
  resultsReleased: boolean;
  answers?: Array<{
    id: string;
    questionId: string;
    response: string;
    isCorrect: boolean | null;
    pointsAwarded: number | null;
    feedback: string | null;
    question?: {
      explanation: string | null;
      correctAnswer: string;
    };
  }>;
}) {
  if (attempt.resultsReleased || attempt.status === QuizAttemptStatus.IN_PROGRESS) {
    return {
      ...attempt,
      answers: attempt.answers?.map((a) => ({
        id: a.id,
        questionId: a.questionId,
        response: a.response,
        isCorrect: a.isCorrect,
        pointsAwarded: a.pointsAwarded,
        feedback: a.feedback,
        ...(attempt.resultsReleased && attempt.status === QuizAttemptStatus.GRADED
          ? {
              explanation: a.question?.explanation ?? a.feedback ?? null,
              correctAnswer: a.question?.correctAnswer ?? null,
            }
          : {}),
      })),
    };
  }

  return {
    id: attempt.id,
    quizId: attempt.quizId,
    userId: attempt.userId,
    attemptNumber: attempt.attemptNumber,
    status: attempt.status,
    startedAt: attempt.startedAt,
    expiresAt: attempt.expiresAt,
    submittedAt: attempt.submittedAt,
    scoreEarned: null,
    maxScore: attempt.maxScore,
    scorePercent: null,
    passed: null,
    teacherFeedback: null,
    resultsReleased: attempt.resultsReleased,
    answers: (attempt.answers || []).map((a) => ({
      id: a.id,
      questionId: a.questionId,
      response: a.response,
      isCorrect: null,
      pointsAwarded: null,
      feedback: null,
    })),
  };
}

export async function listQuizzes(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const tenantId = req.tenantId!;
  const isStaff = isStaffRole(req.tenantRole);
  const studentGradeId = req.membership?.gradeId;
  const courseId = typeof req.query.courseId === 'string' ? req.query.courseId : undefined;

  if (courseId) {
    await assertCourseAndGradeAccess(courseId, req, { allowDraftForStaff: true });
  }

  let teacherCourseWhere = undefined;
  let studentEnrolledClassIds: string[] = [];
  if (req.tenantRole === TenantRole.TEACHER) {
    const scope = await getTeacherAssignedScope(tenantId, req.user!.id);
    teacherCourseWhere = buildTeacherCourseWhere(tenantId, req.user!.id, scope);
  } else if (!isStaff) {
    const ce = await prisma.classEnrollment.findMany({
      where: { tenantId, studentUserId: req.user!.id, status: { not: EnrollmentStatus.CANCELLED } },
      select: { classId: true },
    });
    studentEnrolledClassIds = ce.map((r) => r.classId);
  }

  const quizzes = await prisma.quiz.findMany({
    where: {
      tenantId,
      ...(courseId ? { courseId } : {}),
      ...(teacherCourseWhere ? { course: teacherCourseWhere } : {}),
      ...(!isStaff
        ? {
            status: AssessmentStatus.PUBLISHED,
            course: {
              status: 'PUBLISHED',
              AND: [
                {
                  OR: [{ gradeId: null }, ...(studentGradeId ? [{ gradeId: studentGradeId }] : [])],
                },
                {
                  OR: [
                    { classId: null },
                    ...(studentEnrolledClassIds.length > 0
                      ? [{ classId: { in: studentEnrolledClassIds } }]
                      : []),
                  ],
                },
              ],
            },
            AND: [
              {
                OR: [{ gradeId: null }, ...(studentGradeId ? [{ gradeId: studentGradeId }] : [])],
              },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    include: {
      course: { select: { id: true, title: true, slug: true, gradeId: true } },
      grade: { select: { id: true, name: true, code: true } },
      _count: { select: { questions: true, attempts: true } },
      attempts: {
        where: { tenantId, userId: req.user!.id },
        orderBy: { attemptNumber: 'desc' },
        select: {
          id: true,
          attemptNumber: true,
          status: true,
          scorePercent: true,
          passed: true,
          resultsReleased: true,
        },
      },
    },
  });

  const payload = quizzes.map((quiz) => {
    const myAttempts = quiz.attempts;
    const releasedPassed = myAttempts.some((a) => a.resultsReleased && a.passed === true);
    const inProgress = myAttempts.find((a) => a.status === QuizAttemptStatus.IN_PROGRESS);
    return {
      id: quiz.id,
      tenantId: quiz.tenantId,
      courseId: quiz.courseId,
      lessonId: quiz.lessonId,
      gradeId: quiz.gradeId,
      title: quiz.title,
      description: quiz.description,
      status: quiz.status,
      timeLimitMinutes: quiz.timeLimitMinutes,
      maxAttempts: quiz.maxAttempts,
      passingScorePercent: quiz.passingScorePercent,
      releaseResultsImmediately: quiz.releaseResultsImmediately,
      availableFrom: quiz.availableFrom,
      availableUntil: quiz.availableUntil,
      createdAt: quiz.createdAt,
      course: quiz.course,
      grade: quiz.grade,
      questionCount: quiz._count.questions,
      totalAttemptsCount: isStaff ? quiz._count.attempts : undefined,
      myAttemptCount: myAttempts.length,
      myPassed: releasedPassed,
      inProgressAttemptId: inProgress?.id ?? null,
    };
  });

  return sendSuccess(res, payload);
}

export async function createQuiz(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const data = createQuizSchema.parse(req.body);

  const course = await assertCourseAndGradeAccess(data.courseId, req, {
    allowDraftForStaff: true,
  });

  let effectiveGradeId = data.gradeId !== undefined ? data.gradeId : course.gradeId;
  assertCoordinatorGradeScope(
    req,
    effectiveGradeId,
    'Grade coordinators can only author quizzes in their assigned grade'
  );
  if (effectiveGradeId) {
    const grade = await prisma.gradeLevel.findFirst({
      where: { id: effectiveGradeId, tenantId },
    });
    if (!grade) {
      throw AppError.badRequest('Specified grade level was not found in this organization');
    }
  } else {
    effectiveGradeId = null;
  }

  if (data.lessonId) {
    const lesson = await prisma.lesson.findFirst({
      where: {
        id: data.lessonId,
        section: { courseId: course.id },
      },
    });
    if (!lesson) {
      throw AppError.badRequest('Specified lesson does not belong to this course');
    }
  }

  const quiz = await prisma.$transaction(async (tx) => {
    const created = await tx.quiz.create({
      data: {
        tenantId,
        courseId: course.id,
        lessonId: data.lessonId ?? null,
        gradeId: effectiveGradeId,
        authorId: req.user!.id,
        title: data.title,
        description: data.description ?? null,
        instructions: data.instructions ?? null,
        status: data.status as AssessmentStatus,
        timeLimitMinutes: data.timeLimitMinutes ?? null,
        maxAttempts: data.maxAttempts,
        passingScorePercent: data.passingScorePercent,
        releaseResultsImmediately: data.releaseResultsImmediately,
        availableFrom: data.availableFrom ? new Date(data.availableFrom) : null,
        availableUntil: data.availableUntil ? new Date(data.availableUntil) : null,
      },
    });

    if (data.questions.length > 0) {
      await tx.question.createMany({
        data: data.questions.map((q, idx) => ({
          tenantId,
          quizId: created.id,
          type: q.type as QuestionType,
          prompt: q.prompt,
          explanation: q.explanation ?? null,
          points: q.points,
          orderIndex: q.orderIndex ?? idx,
          options: q.options ? (q.options as Prisma.InputJsonValue) : Prisma.DbNull,
          correctAnswer: q.correctAnswer,
        })),
      });
    }

    return tx.quiz.findUniqueOrThrow({
      where: { id: created.id },
      include: {
        questions: { orderBy: { orderIndex: 'asc' } },
        course: { select: { id: true, title: true, gradeId: true } },
        grade: { select: { id: true, name: true } },
      },
    });
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'QUIZ_CREATED',
    entityType: 'Quiz',
    entityId: quiz.id,
    metadata: { title: quiz.title, courseId: quiz.courseId, status: quiz.status },
    ipAddress: req.ip,
  });

  return sendSuccess(res, quiz, 201);
}

export async function getQuizById(req: Request, res: Response): Promise<Response> {
  const { quizId } = req.params;
  const isStaff = isStaffRole(req.tenantRole);

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: {
      course: {
        select: {
          id: true,
          title: true,
          tenantId: true,
          status: true,
          gradeId: true,
          classId: true,
          subjectId: true,
          authorId: true,
        },
      },
      grade: { select: { id: true, name: true, code: true } },
      questions: { orderBy: { orderIndex: 'asc' } },
    },
  });

  if (!quiz) {
    throw AppError.notFound('Quiz not found');
  }

  await assertAssessmentGradeAndTenantAccess(quiz, req);

  // Never leak answer keys or explanations to students before grading
  const sanitizedQuestions = isStaff
    ? quiz.questions
    : quiz.questions.map((q) => ({
        id: q.id,
        quizId: q.quizId,
        type: q.type,
        prompt: q.prompt,
        points: q.points,
        orderIndex: q.orderIndex,
        options: q.options,
      }));

  return sendSuccess(res, {
    ...quiz,
    questions: sanitizedQuestions,
  });
}

export async function updateQuiz(req: Request, res: Response): Promise<Response> {
  const { quizId } = req.params;
  const data = updateQuizSchema.parse(req.body);

  const existing = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: { course: true },
  });
  if (!existing) {
    throw AppError.notFound('Quiz not found');
  }
  if (existing.tenantId !== req.tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }
  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, existing.course);
  }

  assertCoordinatorGradeScope(
    req,
    existing.gradeId,
    'Grade coordinators can only modify quizzes in their assigned grade'
  );

  const updated = await prisma.quiz.update({
    where: { id: quizId },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.instructions !== undefined ? { instructions: data.instructions } : {}),
      ...(data.status !== undefined ? { status: data.status as AssessmentStatus } : {}),
      ...(data.timeLimitMinutes !== undefined ? { timeLimitMinutes: data.timeLimitMinutes } : {}),
      ...(data.maxAttempts !== undefined ? { maxAttempts: data.maxAttempts } : {}),
      ...(data.passingScorePercent !== undefined
        ? { passingScorePercent: data.passingScorePercent }
        : {}),
      ...(data.releaseResultsImmediately !== undefined
        ? { releaseResultsImmediately: data.releaseResultsImmediately }
        : {}),
      ...(data.availableFrom !== undefined
        ? { availableFrom: data.availableFrom ? new Date(data.availableFrom) : null }
        : {}),
      ...(data.availableUntil !== undefined
        ? { availableUntil: data.availableUntil ? new Date(data.availableUntil) : null }
        : {}),
    },
    include: {
      questions: { orderBy: { orderIndex: 'asc' } },
    },
  });

  await createAuditEvent({
    tenantId: req.tenantId!,
    userId: req.user!.id,
    action: 'QUIZ_UPDATED',
    entityType: 'Quiz',
    entityId: quizId,
    metadata: { status: updated.status, maxAttempts: updated.maxAttempts },
    ipAddress: req.ip,
  });

  return sendSuccess(res, updated);
}

export async function addQuizQuestion(req: Request, res: Response): Promise<Response> {
  const { quizId } = req.params;
  const data = createQuestionSchema.parse(req.body);

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: { course: true },
  });
  if (!quiz) {
    throw AppError.notFound('Quiz not found');
  }
  if (quiz.tenantId !== req.tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }
  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, quiz.course);
  }

  const question = await prisma.question.create({
    data: {
      tenantId: req.tenantId!,
      quizId: quiz.id,
      type: data.type as QuestionType,
      prompt: data.prompt,
      explanation: data.explanation ?? null,
      points: data.points,
      orderIndex: data.orderIndex,
      options: data.options ? (data.options as Prisma.InputJsonValue) : Prisma.DbNull,
      correctAnswer: data.correctAnswer,
    },
  });

  return sendSuccess(res, question, 201);
}

export async function updateQuizQuestion(req: Request, res: Response): Promise<Response> {
  const { quizId, questionId } = req.params;
  const data = updateQuestionSchema.parse(req.body);

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: { course: true },
  });
  if (!quiz) {
    throw AppError.notFound('Quiz not found');
  }
  if (quiz.tenantId !== req.tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }
  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, quiz.course);
  }
  assertCoordinatorGradeScope(
    req,
    quiz.gradeId,
    'Grade coordinators can only modify quizzes in their assigned grade'
  );

  const existing = await prisma.question.findFirst({
    where: { id: questionId, quizId: quiz.id, tenantId: req.tenantId! },
  });
  if (!existing) {
    throw AppError.notFound('Question not found on this quiz');
  }

  const nextType = (data.type ?? existing.type) as QuestionType;
  const updated = await prisma.question.update({
    where: { id: existing.id },
    data: {
      ...(data.type !== undefined ? { type: nextType } : {}),
      ...(data.prompt !== undefined ? { prompt: data.prompt } : {}),
      ...(data.explanation !== undefined ? { explanation: data.explanation } : {}),
      ...(data.points !== undefined ? { points: data.points } : {}),
      ...(data.orderIndex !== undefined ? { orderIndex: data.orderIndex } : {}),
      ...(data.options !== undefined
        ? { options: data.options ? (data.options as Prisma.InputJsonValue) : Prisma.DbNull }
        : nextType === QuestionType.SHORT_ANSWER
        ? { options: Prisma.DbNull }
        : {}),
      ...(data.correctAnswer !== undefined ? { correctAnswer: data.correctAnswer } : {}),
    },
  });

  await createAuditEvent({
    tenantId: req.tenantId!,
    userId: req.user!.id,
    action: 'QUIZ_QUESTION_UPDATED',
    entityType: 'Question',
    entityId: updated.id,
    metadata: { quizId: quiz.id, type: updated.type },
    ipAddress: req.ip,
  });

  return sendSuccess(res, updated);
}

export async function deleteQuizQuestion(req: Request, res: Response): Promise<Response> {
  const { quizId, questionId } = req.params;

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: { course: true },
  });
  if (!quiz) {
    throw AppError.notFound('Quiz not found');
  }
  if (quiz.tenantId !== req.tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }
  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, quiz.course);
  }
  assertCoordinatorGradeScope(
    req,
    quiz.gradeId,
    'Grade coordinators can only modify quizzes in their assigned grade'
  );

  const existing = await prisma.question.findFirst({
    where: { id: questionId, quizId: quiz.id, tenantId: req.tenantId! },
  });
  if (!existing) {
    throw AppError.notFound('Question not found on this quiz');
  }

  await prisma.question.delete({ where: { id: existing.id } });

  await createAuditEvent({
    tenantId: req.tenantId!,
    userId: req.user!.id,
    action: 'QUIZ_QUESTION_DELETED',
    entityType: 'Question',
    entityId: existing.id,
    metadata: { quizId: quiz.id },
    ipAddress: req.ip,
  });

  return sendSuccess(res, { message: 'Question deleted successfully' });
}

export async function startQuizAttempt(req: Request, res: Response): Promise<Response> {
  const { quizId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: {
      course: {
        select: {
          id: true,
          tenantId: true,
          status: true,
          gradeId: true,
          classId: true,
          subjectId: true,
          authorId: true,
        },
      },
      questions: { select: { id: true, points: true } },
    },
  });

  if (!quiz) {
    throw AppError.notFound('Quiz not found');
  }

  await assertAssessmentGradeAndTenantAccess(quiz, req);

  const now = new Date();
  if (quiz.availableFrom && now < quiz.availableFrom) {
    throw AppError.badRequest('This quiz is not yet open for attempts');
  }
  if (quiz.availableUntil && now > quiz.availableUntil) {
    throw AppError.badRequest('This quiz availability window has closed');
  }
  if (quiz.questions.length === 0) {
    throw AppError.badRequest('Quiz has no questions configured yet');
  }

  const maxScore = quiz.questions.reduce((acc, q) => acc + q.points, 0);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existingAttempts = await tx.quizAttempt.findMany({
        where: { tenantId, quizId, userId },
        orderBy: { attemptNumber: 'desc' },
      });

      const latest = existingAttempts[0];
      if (latest && latest.status === QuizAttemptStatus.IN_PROGRESS) {
        if (latest.expiresAt && now > latest.expiresAt) {
          await tx.quizAttempt.update({
            where: { id: latest.id },
            data: {
              status: QuizAttemptStatus.EXPIRED,
              scoreEarned: 0,
              maxScore,
              scorePercent: 0,
              passed: false,
            },
          });
        } else {
          return { attempt: latest, resumed: true };
        }
      }

      if (existingAttempts.length >= quiz.maxAttempts) {
        throw AppError.badRequest('Maximum number of quiz attempts reached');
      }

      const nextNumber = existingAttempts.length + 1;
      const expiresAt = quiz.timeLimitMinutes
        ? new Date(now.getTime() + quiz.timeLimitMinutes * 60_000)
        : null;

      const created = await tx.quizAttempt.create({
        data: {
          tenantId,
          quizId,
          userId,
          attemptNumber: nextNumber,
          status: QuizAttemptStatus.IN_PROGRESS,
          startedAt: now,
          expiresAt,
          maxScore,
          resultsReleased: quiz.releaseResultsImmediately,
        },
      });

      return { attempt: created, resumed: false };
    });

    return sendSuccess(res, result, result.resumed ? 200 : 201);
  } catch (err) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code: unknown }).code === 'P2002'
    ) {
      throw AppError.conflict('Concurrent quiz attempt creation detected; please retry');
    }
    throw err;
  }
}

export async function submitQuizAttempt(req: Request, res: Response): Promise<Response> {
  const { quizId, attemptId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const data = submitAttemptSchema.parse(req.body);

  const attempt = await prisma.quizAttempt.findUnique({
    where: { id: attemptId },
    include: {
      quiz: {
        include: {
          course: {
            select: {
              id: true,
              tenantId: true,
              status: true,
              gradeId: true,
              classId: true,
              subjectId: true,
              authorId: true,
            },
          },
          questions: true,
        },
      },
      answers: true,
    },
  });

  if (!attempt || attempt.quizId !== quizId) {
    throw AppError.notFound('Quiz attempt not found');
  }

  if (attempt.tenantId !== tenantId || attempt.userId !== userId) {
    throw AppError.forbidden('You do not have permission to submit this quiz attempt');
  }

  await assertAssessmentGradeAndTenantAccess(attempt.quiz, req);

  // Idempotent return if same idempotencyKey already completed; otherwise reject duplicate submit
  if (
    attempt.status === QuizAttemptStatus.GRADED ||
    attempt.status === QuizAttemptStatus.SUBMITTED
  ) {
    if (data.idempotencyKey && attempt.idempotencyKey === data.idempotencyKey) {
      return sendSuccess(res, {
        attempt: sanitizeAttemptForStudent(attempt),
        idempotentReplay: true,
      });
    }
    throw AppError.conflict('This quiz attempt has already been submitted');
  }

  const now = new Date();
  if (
    attempt.status === QuizAttemptStatus.EXPIRED ||
    (attempt.expiresAt && now > attempt.expiresAt)
  ) {
    if (attempt.status === QuizAttemptStatus.IN_PROGRESS) {
      await prisma.quizAttempt.updateMany({
        where: { id: attempt.id, status: QuizAttemptStatus.IN_PROGRESS },
        data: {
          status: QuizAttemptStatus.EXPIRED,
          scoreEarned: 0,
          scorePercent: 0,
          passed: false,
        },
      });
    }
    throw AppError.badRequest('Time limit expired for this quiz attempt');
  }

  const responseByQuestionId = new Map<string, string>();
  for (const ans of data.answers) {
    responseByQuestionId.set(ans.questionId, ans.response);
  }

  const gradedAttempt = await prisma.$transaction(async (tx) => {
    const claimed = await tx.quizAttempt.updateMany({
      where: {
        id: attempt.id,
        tenantId,
        userId,
        status: QuizAttemptStatus.IN_PROGRESS,
      },
      data: {
        status: QuizAttemptStatus.SUBMITTED,
        submittedAt: now,
        ...(data.idempotencyKey ? { idempotencyKey: data.idempotencyKey } : {}),
      },
    });

    if (claimed.count === 0) {
      throw AppError.conflict('Duplicate or concurrent quiz submission rejected');
    }

    const existingAnswers = await tx.quizAnswer.findMany({
      where: { attemptId: attempt.id },
    });
    const existingByQuestion = new Map(existingAnswers.map((a) => [a.questionId, a]));

    let scoreEarned = 0;
    let maxScore = 0;
    const newAnswerRows: Array<{
      tenantId: string;
      attemptId: string;
      questionId: string;
      response: string;
      isCorrect: boolean;
      pointsAwarded: number;
      feedback: string | null;
    }> = [];

    for (const q of attempt.quiz.questions) {
      maxScore += q.points;
      const locked = existingByQuestion.get(q.id);
      if (locked) {
        scoreEarned += locked.pointsAwarded ?? 0;
        continue;
      }

      const rawResponse = responseByQuestionId.get(q.id) ?? '';
      const normalizedResponse = rawResponse.trim().toLowerCase();
      const normalizedExpected = q.correctAnswer.trim().toLowerCase();
      const isCorrect = normalizedResponse.length > 0 && normalizedResponse === normalizedExpected;
      const pointsAwarded = isCorrect ? q.points : 0;
      scoreEarned += pointsAwarded;

      newAnswerRows.push({
        tenantId,
        attemptId: attempt.id,
        questionId: q.id,
        response: rawResponse,
        isCorrect,
        pointsAwarded,
        feedback: isCorrect ? 'Correct' : q.explanation ?? null,
      });
    }

    if (newAnswerRows.length > 0) {
      await tx.quizAnswer.createMany({ data: newAnswerRows });
    }

    const scorePercent =
      maxScore > 0 ? Math.round((scoreEarned / maxScore) * 10000) / 100 : 100;
    const passed = scorePercent >= attempt.quiz.passingScorePercent;

    const updated = await tx.quizAttempt.update({
      where: { id: attempt.id },
      data: {
        status: QuizAttemptStatus.GRADED,
        scoreEarned,
        maxScore,
        scorePercent,
        passed,
        resultsReleased: attempt.quiz.releaseResultsImmediately,
      },
      include: {
        answers: {
          include: {
            question: {
              select: { explanation: true, correctAnswer: true },
            },
          },
        },
      },
    });

    await enqueueOutboxJob({
      tx,
      tenantId,
      queueName: 'assessments',
      jobName: 'QUIZ_GRADED',
      idempotencyKey: `quiz-graded-${attempt.id}`,
      payload: {
        attemptId: attempt.id,
        quizId: attempt.quizId,
        userId,
        scorePercent,
        passed,
        resultsReleased: attempt.quiz.releaseResultsImmediately,
      },
    });

    return updated;
  });

  scheduleOutboxDrain();

  const gamificationResult = await recordQuizCompletionGamification(
    tenantId,
    userId,
    attempt.quizId,
    attempt.quiz.title,
    gradedAttempt.scorePercent ?? 0,
    Boolean(gradedAttempt.passed)
  ).catch(() => null);

  return sendSuccess(res, {
    attempt: sanitizeAttemptForStudent(gradedAttempt),
    idempotentReplay: false,
    ...(gamificationResult ? { gamificationUpdate: gamificationResult } : {}),
  });
}

export async function checkQuizQuestionAnswer(req: Request, res: Response): Promise<Response> {
  const { quizId, attemptId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const data = checkAnswerSchema.parse(req.body);

  const attempt = await prisma.quizAttempt.findUnique({
    where: { id: attemptId },
    include: {
      quiz: {
        include: {
          course: {
            select: {
              id: true,
              tenantId: true,
              status: true,
              gradeId: true,
              classId: true,
              subjectId: true,
              authorId: true,
            },
          },
          questions: true,
        },
      },
    },
  });

  if (!attempt || attempt.quizId !== quizId) {
    throw AppError.notFound('Quiz attempt not found');
  }

  if (attempt.tenantId !== tenantId || attempt.userId !== userId) {
    throw AppError.forbidden('You do not have permission to check answers for this attempt');
  }

  await assertAssessmentGradeAndTenantAccess(attempt.quiz, req);

  if (attempt.status !== QuizAttemptStatus.IN_PROGRESS) {
    throw AppError.conflict('This quiz attempt has already been submitted');
  }

  const now = new Date();
  if (attempt.expiresAt && now > attempt.expiresAt) {
    await prisma.quizAttempt.updateMany({
      where: { id: attempt.id, status: QuizAttemptStatus.IN_PROGRESS },
      data: {
        status: QuizAttemptStatus.EXPIRED,
        scoreEarned: 0,
        scorePercent: 0,
        passed: false,
      },
    });
    throw AppError.badRequest('Time limit expired for this quiz attempt');
  }

  if (!attempt.quiz.releaseResultsImmediately) {
    throw AppError.badRequest('Instant question checking is disabled for this assessment');
  }

  const question = attempt.quiz.questions.find((q) => q.id === data.questionId);
  if (!question) {
    throw AppError.notFound('Question not found in this quiz');
  }

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.quizAnswer.findUnique({
      where: {
        attemptId_questionId: {
          attemptId: attempt.id,
          questionId: question.id,
        },
      },
    });

    if (existing) {
      return {
        questionId: question.id,
        response: existing.response,
        isCorrect: Boolean(existing.isCorrect),
        pointsAwarded: existing.pointsAwarded ?? 0,
        correctAnswer: question.correctAnswer,
        explanation: question.explanation ?? null,
        feedback: existing.feedback,
        alreadyChecked: true,
      };
    }

    const normalizedResponse = data.response.trim().toLowerCase();
    const normalizedExpected = question.correctAnswer.trim().toLowerCase();
    const isCorrect = normalizedResponse.length > 0 && normalizedResponse === normalizedExpected;
    const pointsAwarded = isCorrect ? question.points : 0;
    const feedback = isCorrect ? 'Correct' : question.explanation ?? null;

    await tx.quizAnswer.create({
      data: {
        tenantId,
        attemptId: attempt.id,
        questionId: question.id,
        response: data.response,
        isCorrect,
        pointsAwarded,
        feedback,
      },
    });

    return {
      questionId: question.id,
      response: data.response,
      isCorrect,
      pointsAwarded,
      correctAnswer: question.correctAnswer,
      explanation: question.explanation ?? null,
      feedback,
      alreadyChecked: false,
    };
  });

  return sendSuccess(res, result);
}

export async function getMyQuizAttempts(req: Request, res: Response): Promise<Response> {
  const { quizId } = req.params;
  const tenantId = req.tenantId!;

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: {
      course: {
        select: {
          id: true,
          tenantId: true,
          status: true,
          gradeId: true,
          classId: true,
          subjectId: true,
          authorId: true,
        },
      },
    },
  });
  if (!quiz) {
    throw AppError.notFound('Quiz not found');
  }
  await assertAssessmentGradeAndTenantAccess(quiz, req);

  const attempts = await prisma.quizAttempt.findMany({
    where: { tenantId, quizId, userId: req.user!.id },
    orderBy: { attemptNumber: 'desc' },
    include: {
      answers: {
        include: {
          question: {
            select: { explanation: true, correctAnswer: true },
          },
        },
      },
    },
  });

  return sendSuccess(res, attempts.map(sanitizeAttemptForStudent));
}

export async function listQuizAttemptsForStaff(req: Request, res: Response): Promise<Response> {
  const { quizId } = req.params;
  const tenantId = req.tenantId!;

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: { course: true },
  });
  if (!quiz) {
    throw AppError.notFound('Quiz not found');
  }
  if (quiz.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }
  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(tenantId, req.user!.id, quiz.course);
  }

  const attempts = await prisma.quizAttempt.findMany({
    where: { tenantId, quizId },
    orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
    include: {
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
      answers: true,
    },
  });

  return sendSuccess(res, attempts);
}

export async function gradeQuizAttemptByStaff(req: Request, res: Response): Promise<Response> {
  const { quizId, attemptId } = req.params;
  const tenantId = req.tenantId!;
  const data = manualGradeAttemptSchema.parse(req.body);

  const attempt = await prisma.quizAttempt.findUnique({
    where: { id: attemptId },
    include: { quiz: { include: { course: true } } },
  });

  if (!attempt || attempt.quizId !== quizId) {
    throw AppError.notFound('Quiz attempt not found');
  }
  if (attempt.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }
  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(tenantId, req.user!.id, attempt.quiz.course);
  }

  const maxScore = attempt.maxScore ?? 100;
  const scoreEarned =
    data.scoreEarned !== undefined
      ? Math.min(maxScore, Math.max(0, data.scoreEarned))
      : attempt.scoreEarned ?? 0;
  const scorePercent =
    maxScore > 0 ? Math.round((scoreEarned / maxScore) * 10000) / 100 : 0;
  const passed = scorePercent >= attempt.quiz.passingScorePercent;

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.quizAttempt.update({
      where: { id: attempt.id },
      data: {
        status: QuizAttemptStatus.GRADED,
        scoreEarned,
        scorePercent,
        passed,
        teacherFeedback:
          data.teacherFeedback !== undefined ? data.teacherFeedback : attempt.teacherFeedback,
        resultsReleased: data.resultsReleased,
      },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
        answers: true,
      },
    });

    if (saved.resultsReleased) {
      await enqueueOutboxJob({
        tx,
        tenantId,
        queueName: 'assessments',
        jobName: 'QUIZ_GRADED',
        idempotencyKey: `quiz-graded-released-${attempt.id}-${scoreEarned}-${passed}`,
        payload: {
          attemptId: attempt.id,
          quizId: attempt.quizId,
          userId: attempt.userId,
          scorePercent,
          passed,
          resultsReleased: true,
        },
      });
    }

    return saved;
  });

  if (updated.resultsReleased) {
    scheduleOutboxDrain();
  }

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'QUIZ_ATTEMPT_GRADED',
    entityType: 'QuizAttempt',
    entityId: updated.id,
    metadata: { scoreEarned, scorePercent, passed, resultsReleased: updated.resultsReleased },
    ipAddress: req.ip,
  });

  return sendSuccess(res, updated);
}
