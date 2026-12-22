import {
  AssessmentStatus,
  EnrollmentStatus,
  SubmissionStatus,
  TenantRole,
} from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import { getPrivateStorageProvider } from '../../integrations/storage/privateStorageProvider.js';
import { enqueueOutboxJob, scheduleOutboxDrain } from '../../jobs/queueManager.js';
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

const PRACTICAL_TYPES = ['DOCUMENT', 'SPREADSHEET', 'PRESENTATION', 'PROJECT'] as const;

const createAssignmentSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid().optional().nullable(),
  gradeId: z.string().uuid().optional().nullable(),
  title: z.string().min(2).max(200).trim(),
  description: z.string().min(2).trim(),
  instructions: z.string().optional().nullable(),
  practicalType: z.enum(PRACTICAL_TYPES).default('DOCUMENT'),
  maxScore: z.coerce.number().int().min(1).max(1000).default(100),
  passingScore: z.coerce.number().int().min(0).max(1000).default(50),
  dueDate: z.string().datetime().optional().nullable(),
  allowLateSubmissions: z.boolean().default(true),
  allowResubmission: z.boolean().default(true),
  allowedFileTypes: z
    .array(z.string().min(1).max(12))
    .optional()
    .default(['pdf', 'docx', 'xlsx', 'pptx', 'png', 'jpg', 'txt', 'csv', 'zip']),
  maxFileSizeBytes: z.coerce.number().int().min(1024).max(5_242_880).default(5_242_880),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('DRAFT'),
});

const updateAssignmentSchema = createAssignmentSchema
  .omit({ courseId: true })
  .partial();

const submitAssignmentSchema = z.object({
  textResponse: z.string().max(20_000).optional().nullable(),
  submissionNotes: z.string().max(2000).optional().nullable(),
  idempotencyKey: z.string().min(1).max(128).optional(),
  attachment: z
    .object({
      fileName: z.string().min(1).max(200),
      mimeType: z.string().min(1).max(120).default('application/octet-stream'),
      contentBase64: z.string().min(1),
    })
    .optional()
    .nullable(),
});

const gradeSubmissionSchema = z.object({
  score: z.coerce.number().min(0),
  feedback: z.string().max(5000).optional().nullable(),
  status: z.enum(['GRADED', 'RETURNED']).default('GRADED'),
});

function toClientSubmission<T extends { attachmentStorageKey?: string | null }>(sub: T | null) {
  if (!sub) return null;
  const { attachmentStorageKey: _hidden, ...rest } = sub;
  return {
    ...rest,
    hasAttachment: Boolean(_hidden),
  };
}

export async function listAssignments(req: Request, res: Response): Promise<Response> {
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

  const assignments = await prisma.assignment.findMany({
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
      submissions: {
        where: { tenantId, userId: req.user!.id },
        take: 1,
      },
    },
  });

  const payload = assignments.map((a) => ({
    id: a.id,
    tenantId: a.tenantId,
    courseId: a.courseId,
    lessonId: a.lessonId,
    gradeId: a.gradeId,
    title: a.title,
    description: a.description,
    instructions: a.instructions,
    practicalType: a.practicalType,
    maxScore: a.maxScore,
    passingScore: a.passingScore,
    dueDate: a.dueDate,
    allowLateSubmissions: a.allowLateSubmissions,
    allowResubmission: a.allowResubmission,
    allowedFileTypes: a.allowedFileTypes,
    maxFileSizeBytes: a.maxFileSizeBytes,
    status: a.status,
    createdAt: a.createdAt,
    course: a.course,
    grade: a.grade,
    submissionCount: isStaff ? a._count.submissions : undefined,
    mySubmission: toClientSubmission(a.submissions[0] || null),
  }));

  return sendSuccess(res, payload);
}

export async function createAssignment(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const data = createAssignmentSchema.parse(req.body);

  if (data.passingScore > data.maxScore) {
    throw AppError.badRequest('Passing score cannot exceed maximum score');
  }

  const course = await assertCourseAndGradeAccess(data.courseId, req, {
    allowDraftForStaff: true,
  });

  let effectiveGradeId = data.gradeId !== undefined ? data.gradeId : course.gradeId;
  assertCoordinatorGradeScope(
    req,
    effectiveGradeId,
    'Grade coordinators can only author assignments in their assigned grade'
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
      where: { id: data.lessonId, section: { courseId: course.id } },
    });
    if (!lesson) {
      throw AppError.badRequest('Specified lesson does not belong to this course');
    }
  }

  const assignment = await prisma.assignment.create({
    data: {
      tenantId,
      courseId: course.id,
      lessonId: data.lessonId ?? null,
      gradeId: effectiveGradeId,
      authorId: req.user!.id,
      title: data.title,
      description: data.description,
      instructions: data.instructions ?? null,
      practicalType: data.practicalType,
      maxScore: data.maxScore,
      passingScore: data.passingScore,
      dueDate: data.dueDate ? new Date(data.dueDate) : null,
      allowLateSubmissions: data.allowLateSubmissions,
      allowResubmission: data.allowResubmission,
      allowedFileTypes: data.allowedFileTypes.map((t) =>
        t.replace(/^\./, '').trim().toLowerCase()
      ),
      maxFileSizeBytes: data.maxFileSizeBytes,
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
    action: 'ASSIGNMENT_CREATED',
    entityType: 'Assignment',
    entityId: assignment.id,
    metadata: { title: assignment.title, practicalType: assignment.practicalType },
    ipAddress: req.ip,
  });

  return sendSuccess(res, assignment, 201);
}

export async function getAssignmentById(req: Request, res: Response): Promise<Response> {
  const { assignmentId } = req.params;
  const isStaff = isStaffRole(req.tenantRole);

  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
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
      _count: { select: { submissions: true } },
      submissions: {
        where: { tenantId: req.tenantId!, userId: req.user!.id },
        take: 1,
      },
    },
  });

  if (!assignment) {
    throw AppError.notFound('Assignment not found');
  }

  await assertAssessmentGradeAndTenantAccess(assignment, req);

  return sendSuccess(res, {
    ...assignment,
    submissions: undefined,
    submissionCount: isStaff ? assignment._count.submissions : undefined,
    mySubmission: toClientSubmission(assignment.submissions[0] || null),
  });
}

export async function updateAssignment(req: Request, res: Response): Promise<Response> {
  const { assignmentId } = req.params;
  const data = updateAssignmentSchema.parse(req.body);

  const existing = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    include: { course: true },
  });
  if (!existing) {
    throw AppError.notFound('Assignment not found');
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
    'Grade coordinators can only modify assignments in their assigned grade'
  );

  const nextMax = data.maxScore ?? existing.maxScore;
  const nextPass = data.passingScore ?? existing.passingScore;
  if (nextPass > nextMax) {
    throw AppError.badRequest('Passing score cannot exceed maximum score');
  }

  const updated = await prisma.assignment.update({
    where: { id: assignmentId },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.instructions !== undefined ? { instructions: data.instructions } : {}),
      ...(data.practicalType !== undefined ? { practicalType: data.practicalType } : {}),
      ...(data.maxScore !== undefined ? { maxScore: data.maxScore } : {}),
      ...(data.passingScore !== undefined ? { passingScore: data.passingScore } : {}),
      ...(data.dueDate !== undefined
        ? { dueDate: data.dueDate ? new Date(data.dueDate) : null }
        : {}),
      ...(data.allowLateSubmissions !== undefined
        ? { allowLateSubmissions: data.allowLateSubmissions }
        : {}),
      ...(data.allowResubmission !== undefined
        ? { allowResubmission: data.allowResubmission }
        : {}),
      ...(data.status !== undefined ? { status: data.status as AssessmentStatus } : {}),
    },
  });

  return sendSuccess(res, updated);
}

export async function submitAssignment(req: Request, res: Response): Promise<Response> {
  const { assignmentId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;
  const data = submitAssignmentSchema.parse(req.body);

  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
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

  if (!assignment) {
    throw AppError.notFound('Assignment not found');
  }

  await assertAssessmentGradeAndTenantAccess(assignment, req);

  const trimmedText = data.textResponse?.trim() || null;
  if (!trimmedText && !data.attachment) {
    throw AppError.badRequest('Provide either a text response or an attachment file');
  }

  const now = new Date();
  const isLate = Boolean(assignment.dueDate && now > assignment.dueDate);
  if (isLate && !assignment.allowLateSubmissions) {
    throw AppError.badRequest('Assignment due date has passed and late submissions are closed');
  }

  const existing = await prisma.assignmentSubmission.findUnique({
    where: {
      tenantId_assignmentId_userId: {
        tenantId,
        assignmentId,
        userId,
      },
    },
  });

  if (existing && data.idempotencyKey && existing.idempotencyKey === data.idempotencyKey) {
    return sendSuccess(res, {
      submission: toClientSubmission(existing),
      idempotentReplay: true,
    });
  }

  if (existing && !assignment.allowResubmission) {
    throw AppError.conflict('Resubmissions are not permitted for this assignment');
  }

  const storage = getPrivateStorageProvider();
  let savedAttachment: Awaited<ReturnType<typeof storage.saveAttachment>> | null = null;
  if (data.attachment) {
    savedAttachment = await storage.saveAttachment({
      tenantId,
      assignmentId,
      fileName: data.attachment.fileName,
      mimeType: data.attachment.mimeType,
      contentBase64: data.attachment.contentBase64,
      allowedFileTypes: assignment.allowedFileTypes,
      maxFileSizeBytes: assignment.maxFileSizeBytes,
    });
  }

  try {
    const submission = await prisma.$transaction(async (tx) => {
      const current = await tx.assignmentSubmission.findUnique({
        where: {
          tenantId_assignmentId_userId: {
            tenantId,
            assignmentId,
            userId,
          },
        },
      });

      if (current && !assignment.allowResubmission) {
        throw AppError.conflict('Resubmissions are not permitted for this assignment');
      }

      if (current) {
        return tx.assignmentSubmission.update({
          where: { id: current.id },
          data: {
            status: SubmissionStatus.RESUBMITTED,
            textResponse: trimmedText ?? current.textResponse,
            submissionNotes: data.submissionNotes ?? current.submissionNotes,
            ...(savedAttachment
              ? {
                  attachmentStorageKey: savedAttachment.storageKey,
                  attachmentFileName: savedAttachment.sanitizedFileName,
                  attachmentMimeType: savedAttachment.mimeType,
                  attachmentSizeBytes: savedAttachment.sizeBytes,
                }
              : {}),
            submissionCount: current.submissionCount + 1,
            isLate,
            idempotencyKey: data.idempotencyKey ?? null,
            submittedAt: now,
          },
        });
      }

      return tx.assignmentSubmission.create({
        data: {
          tenantId,
          assignmentId,
          userId,
          status: SubmissionStatus.SUBMITTED,
          textResponse: trimmedText,
          submissionNotes: data.submissionNotes ?? null,
          attachmentStorageKey: savedAttachment?.storageKey ?? null,
          attachmentFileName: savedAttachment?.sanitizedFileName ?? null,
          attachmentMimeType: savedAttachment?.mimeType ?? null,
          attachmentSizeBytes: savedAttachment?.sizeBytes ?? null,
          submissionCount: 1,
          isLate,
          idempotencyKey: data.idempotencyKey ?? null,
          submittedAt: now,
        },
      });
    });

    if (
      savedAttachment &&
      existing?.attachmentStorageKey &&
      existing.attachmentStorageKey !== savedAttachment.storageKey
    ) {
      await storage.deleteAttachment(existing.attachmentStorageKey);
    }

    await createAuditEvent({
      tenantId,
      userId,
      action: existing ? 'ASSIGNMENT_RESUBMITTED' : 'ASSIGNMENT_SUBMITTED',
      entityType: 'AssignmentSubmission',
      entityId: submission.id,
      metadata: {
        assignmentId,
        hasAttachment: Boolean(submission.attachmentStorageKey),
        isLate,
      },
      ipAddress: req.ip,
    });

    return sendSuccess(
      res,
      {
        submission: toClientSubmission(submission),
        idempotentReplay: false,
      },
      existing ? 200 : 201
    );
  } catch (err) {
    if (savedAttachment) {
      await storage.deleteAttachment(savedAttachment.storageKey);
    }
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code: unknown }).code === 'P2002'
    ) {
      throw AppError.conflict('Concurrent assignment submission detected; please retry');
    }
    throw err;
  }
}

export async function listAssignmentSubmissions(req: Request, res: Response): Promise<Response> {
  const { assignmentId } = req.params;
  const tenantId = req.tenantId!;

  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    include: { course: true },
  });
  if (!assignment) {
    throw AppError.notFound('Assignment not found');
  }
  if (assignment.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }
  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(tenantId, req.user!.id, assignment.course);
  }

  const submissions = await prisma.assignmentSubmission.findMany({
    where: { tenantId, assignmentId },
    orderBy: { submittedAt: 'desc' },
    include: {
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
      gradedBy: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  return sendSuccess(
    res,
    submissions.map((s) => toClientSubmission(s))
  );
}

export async function gradeAssignmentSubmission(req: Request, res: Response): Promise<Response> {
  const { assignmentId, submissionId } = req.params;
  const tenantId = req.tenantId!;
  const data = gradeSubmissionSchema.parse(req.body);

  const submission = await prisma.assignmentSubmission.findUnique({
    where: { id: submissionId },
    include: { assignment: { include: { course: true } } },
  });

  if (!submission || submission.assignmentId !== assignmentId) {
    throw AppError.notFound('Assignment submission not found');
  }
  if (submission.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }
  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(tenantId, req.user!.id, submission.assignment.course);
  }
  if (data.score > submission.assignment.maxScore) {
    throw AppError.badRequest(
      `Score cannot exceed assignment maximum score (${submission.assignment.maxScore})`
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const graded = await tx.assignmentSubmission.update({
      where: { id: submission.id },
      data: {
        status: data.status as SubmissionStatus,
        score: data.score,
        feedback: data.feedback ?? null,
        gradedById: req.user!.id,
        gradedAt: new Date(),
      },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
        gradedBy: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    await enqueueOutboxJob({
      tx,
      tenantId,
      queueName: 'assessments',
      jobName: 'ASSIGNMENT_GRADED',
      idempotencyKey: `assignment-graded-${submission.id}-${graded.updatedAt.getTime()}`,
      payload: {
        submissionId: graded.id,
        assignmentId,
        studentUserId: graded.userId,
        graderId: req.user!.id,
        score: data.score,
      },
    });

    return graded;
  });

  scheduleOutboxDrain();

  return sendSuccess(res, toClientSubmission(updated));
}

export async function downloadAssignmentAttachment(
  req: Request,
  res: Response
): Promise<Response | void> {
  const { submissionId } = req.params;
  const tenantId = req.tenantId!;

  const submission = await prisma.assignmentSubmission.findUnique({
    where: { id: submissionId },
    include: { assignment: { include: { course: true } } },
  });

  if (!submission) {
    throw AppError.notFound('Submission not found');
  }

  if (submission.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(tenantId, req.user!.id, submission.assignment.course);
  }

  const isStaff = isStaffRole(req.tenantRole);
  if (!isStaff && submission.userId !== req.user!.id) {
    throw AppError.forbidden('You can only download your own assignment submission attachment');
  }

  if (!submission.attachmentStorageKey) {
    throw AppError.notFound('No attachment file is associated with this submission');
  }

  const storage = getPrivateStorageProvider();
  const buffer = await storage.readAttachment(submission.attachmentStorageKey);
  const safeDownloadName = (submission.attachmentFileName || 'attachment.bin').replace(
    /[^a-zA-Z0-9._-]/g,
    '_'
  );

  res.setHeader('Content-Type', submission.attachmentMimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');

  return res.status(200).send(buffer);
}
