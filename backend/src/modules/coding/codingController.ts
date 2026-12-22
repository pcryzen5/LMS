import { AssessmentStatus, CodingSubmissionStatus, EnrollmentStatus, Prisma, TenantRole } from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import {
  CodingTestCase,
  getCodingExecutionProvider,
} from '../../integrations/coding/codingExecutionProvider.js';
import {
  assertAssessmentGradeAndTenantAccess,
  assertCourseAndGradeAccess,
  assertLearnerOrStaff,
  isStaffRole,
} from '../../middleware/phase4Tenancy.js';
import { assertCoordinatorGradeScope } from '../../middleware/tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import {
  assertTeacherCanAccessCourse,
  buildTeacherCourseWhere,
  getTeacherAssignedScope,
} from '../../services/teacherScopeService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const SUPPORTED_LANGUAGES = ['python', 'javascript', 'scratch_pseudocode'] as const;

const testCaseSchema = z.object({
  id: z.string().min(1),
  input: z.string().default(''),
  expectedOutput: z.string().default(''),
  isHidden: z.boolean().optional().default(false),
  points: z.coerce.number().int().min(0).optional().default(10),
});

const createCodingExerciseSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid().optional().nullable(),
  gradeId: z.string().uuid().optional().nullable(),
  title: z.string().min(2).max(200).trim(),
  description: z.string().min(2).trim(),
  instructions: z.string().optional().nullable(),
  language: z.enum(SUPPORTED_LANGUAGES).default('python'),
  starterCode: z.string().max(20_000).default(''),
  solutionCode: z.string().max(20_000).optional().nullable(),
  testCases: z.array(testCaseSchema).default([]),
  maxScore: z.coerce.number().int().min(1).max(1000).default(100),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('DRAFT'),
});

const updateCodingExerciseSchema = createCodingExerciseSchema
  .omit({ courseId: true })
  .partial();

const executeOrSubmitSchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGES).optional(),
  sourceCode: z.string().min(1, 'Source code cannot be empty').max(30_000),
  idempotencyKey: z.string().min(1).max(128).optional(),
});

function sanitizeExerciseForRole<
  T extends {
    solutionCode?: string | null;
    testCases: unknown;
  },
>(exercise: T, isStaff: boolean) {
  const testCases = Array.isArray(exercise.testCases)
    ? (exercise.testCases as CodingTestCase[])
    : [];

  if (isStaff) {
    return exercise;
  }

  return {
    ...exercise,
    solutionCode: undefined,
    testCases: testCases.filter((tc) => !tc.isHidden),
  };
}

export async function getSandboxStatus(_req: Request, res: Response): Promise<Response> {
  const provider = getCodingExecutionProvider();
  return sendSuccess(res, provider.getSandboxStatus());
}

export async function listCodingExercises(req: Request, res: Response): Promise<Response> {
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

  const exercises = await prisma.codingExercise.findMany({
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
      _count: { select: { submissions: true } },
    },
  });

  const provider = getCodingExecutionProvider();

  return sendSuccess(res, {
    sandboxStatus: provider.getSandboxStatus(),
    exercises: exercises.map((ex) => sanitizeExerciseForRole(ex, isStaff)),
  });
}

export async function createCodingExercise(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const data = createCodingExerciseSchema.parse(req.body);

  const course = await assertCourseAndGradeAccess(data.courseId, req, {
    allowDraftForStaff: true,
  });

  let effectiveGradeId = data.gradeId !== undefined ? data.gradeId : course.gradeId;
  assertCoordinatorGradeScope(
    req,
    effectiveGradeId,
    'Grade coordinators can only author coding exercises in their assigned grade'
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

  const exercise = await prisma.codingExercise.create({
    data: {
      tenantId,
      courseId: course.id,
      lessonId: data.lessonId ?? null,
      gradeId: effectiveGradeId,
      authorId: req.user!.id,
      title: data.title,
      description: data.description,
      instructions: data.instructions ?? null,
      language: data.language,
      starterCode: data.starterCode,
      solutionCode: data.solutionCode ?? null,
      testCases: data.testCases as Prisma.InputJsonValue,
      maxScore: data.maxScore,
      status: data.status as AssessmentStatus,
    },
    include: {
      course: { select: { id: true, title: true, gradeId: true } },
      grade: { select: { id: true, name: true } },
    },
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'CODING_EXERCISE_CREATED',
    entityType: 'CodingExercise',
    entityId: exercise.id,
    metadata: { title: exercise.title, language: exercise.language },
    ipAddress: req.ip,
  });

  return sendSuccess(res, exercise, 201);
}

export async function getCodingExerciseById(req: Request, res: Response): Promise<Response> {
  const { exerciseId } = req.params;
  const tenantId = req.tenantId!;
  const isStaff = isStaffRole(req.tenantRole);

  const exercise = await prisma.codingExercise.findUnique({
    where: { id: exerciseId },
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
    },
  });

  if (!exercise) {
    throw AppError.notFound('Coding exercise not found');
  }

  await assertAssessmentGradeAndTenantAccess(exercise, req);

  const submissions = await prisma.codingSubmission.findMany({
    where: {
      tenantId,
      exerciseId,
      ...(isStaff ? {} : { userId: req.user!.id }),
    },
    orderBy: { submittedAt: 'desc' },
    take: 20,
    include: isStaff
      ? { user: { select: { id: true, firstName: true, lastName: true, email: true } } }
      : undefined,
  });

  const provider = getCodingExecutionProvider();

  return sendSuccess(res, {
    exercise: sanitizeExerciseForRole(exercise, isStaff),
    sandboxStatus: provider.getSandboxStatus(),
    submissions,
  });
}

export async function updateCodingExercise(req: Request, res: Response): Promise<Response> {
  const { exerciseId } = req.params;
  const data = updateCodingExerciseSchema.parse(req.body);

  const existing = await prisma.codingExercise.findUnique({
    where: { id: exerciseId },
    include: { course: true },
  });
  if (!existing) {
    throw AppError.notFound('Coding exercise not found');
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
    'Grade coordinators can only modify coding exercises in their assigned grade'
  );

  const updated = await prisma.codingExercise.update({
    where: { id: exerciseId },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.instructions !== undefined ? { instructions: data.instructions } : {}),
      ...(data.language !== undefined ? { language: data.language } : {}),
      ...(data.starterCode !== undefined ? { starterCode: data.starterCode } : {}),
      ...(data.solutionCode !== undefined ? { solutionCode: data.solutionCode } : {}),
      ...(data.testCases !== undefined
        ? { testCases: data.testCases as Prisma.InputJsonValue }
        : {}),
      ...(data.maxScore !== undefined ? { maxScore: data.maxScore } : {}),
      ...(data.status !== undefined ? { status: data.status as AssessmentStatus } : {}),
    },
  });

  return sendSuccess(res, updated);
}

export async function runCodingExercise(req: Request, res: Response): Promise<Response> {
  const { exerciseId } = req.params;
  const tenantId = req.tenantId!;
  const data = executeOrSubmitSchema.parse(req.body);

  const exercise = await prisma.codingExercise.findUnique({
    where: { id: exerciseId },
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

  if (!exercise) {
    throw AppError.notFound('Coding exercise not found');
  }

  await assertAssessmentGradeAndTenantAccess(exercise, req);

  const provider = getCodingExecutionProvider();
  const result = await provider.execute({
    tenantId,
    userId: req.user!.id,
    exerciseId,
    language: data.language || exercise.language,
    sourceCode: data.sourceCode,
    testCases: Array.isArray(exercise.testCases)
      ? (exercise.testCases as unknown as CodingTestCase[])
      : [],
  });

  return sendSuccess(res, result);
}

export async function submitCodingExercise(req: Request, res: Response): Promise<Response> {
  const { exerciseId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const data = executeOrSubmitSchema.parse(req.body);

  const exercise = await prisma.codingExercise.findUnique({
    where: { id: exerciseId },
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

  if (!exercise) {
    throw AppError.notFound('Coding exercise not found');
  }

  await assertAssessmentGradeAndTenantAccess(exercise, req);

  if (data.idempotencyKey) {
    const existing = await prisma.codingSubmission.findUnique({
      where: {
        tenantId_idempotencyKey: {
          tenantId,
          idempotencyKey: data.idempotencyKey,
        },
      },
    });
    if (existing) {
      return sendSuccess(res, {
        submission: existing,
        sandboxStatus: getCodingExecutionProvider().getSandboxStatus(),
        idempotentReplay: true,
      });
    }
  }

  const provider = getCodingExecutionProvider();
  const sandboxStatus = provider.getSandboxStatus();

  if (!provider.isExecutionEnabled()) {
    const recorded = await prisma.codingSubmission.create({
      data: {
        tenantId,
        exerciseId,
        userId,
        language: data.language || exercise.language,
        sourceCode: data.sourceCode,
        status: CodingSubmissionStatus.RECORDED_DISABLED,
        statusReason: sandboxStatus.statusMessage,
        stdout: null,
        stderr: null,
        testResults: Prisma.DbNull,
        score: null,
        idempotencyKey: data.idempotencyKey ?? null,
      },
    });

    await createAuditEvent({
      tenantId,
      userId,
      action: 'CODING_SUBMISSION_RECORDED_DISABLED',
      entityType: 'CodingSubmission',
      entityId: recorded.id,
      metadata: { exerciseId, language: recorded.language },
      ipAddress: req.ip,
    });

    return sendSuccess(
      res,
      {
        submission: recorded,
        sandboxStatus,
        idempotentReplay: false,
      },
      201
    );
  }

  const execResult = await provider.execute({
    tenantId,
    userId,
    exerciseId,
    language: data.language || exercise.language,
    sourceCode: data.sourceCode,
    testCases: Array.isArray(exercise.testCases)
      ? (exercise.testCases as unknown as CodingTestCase[])
      : [],
  });

  const statusMap = {
    PASSED: CodingSubmissionStatus.PASSED,
    FAILED: CodingSubmissionStatus.FAILED,
    ERROR: CodingSubmissionStatus.ERROR,
  } as const;

  const submission = await prisma.codingSubmission.create({
    data: {
      tenantId,
      exerciseId,
      userId,
      language: data.language || exercise.language,
      sourceCode: data.sourceCode,
      status: statusMap[execResult.status],
      statusReason: 'Executed in isolated external sandbox',
      stdout: execResult.stdout,
      stderr: execResult.stderr,
      testResults: execResult.testResults as Prisma.InputJsonValue,
      score: execResult.score,
      idempotencyKey: data.idempotencyKey ?? null,
    },
  });

  return sendSuccess(
    res,
    {
      submission,
      sandboxStatus,
      idempotentReplay: false,
    },
    201
  );
}
