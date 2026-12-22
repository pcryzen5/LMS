import {
  AssessmentStatus,
  CertificateStatus,
  EnrollmentStatus,
  LessonProgressStatus,
  SubmissionStatus,
  TenantRole,
} from '@prisma/client';
import crypto from 'crypto';
import { Request, Response } from 'express';
import { z } from 'zod';
import { enqueueOutboxJob, scheduleOutboxDrain } from '../../jobs/queueManager.js';
import {
  assertCourseAndGradeAccess,
  assertLearnerOrStaff,
} from '../../middleware/phase4Tenancy.js';
import { getCoordinatorGradeId } from '../../middleware/tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import {
  buildTeacherCourseWhere,
  getTeacherAssignedScope,
} from '../../services/teacherScopeService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const revokeCertificateSchema = z.object({
  reason: z.string().min(2).max(500).trim().optional(),
});

interface EligibilityDetails {
  eligible: boolean;
  enrolled: boolean;
  totalLessons: number;
  completedLessons: number;
  totalPublishedQuizzes: number;
  passedQuizzes: number;
  totalPublishedAssignments: number;
  passedAssignments: number;
  unmetReasons: string[];
}

async function evaluateCourseEligibility(
  tenantId: string,
  userId: string,
  courseId: string
): Promise<EligibilityDetails> {
  const [enrollment, sections, publishedQuizzes, publishedAssignments] = await Promise.all([
    prisma.enrollment.findUnique({
      where: {
        tenantId_userId_courseId: { tenantId, userId, courseId },
      },
    }),
    prisma.courseSection.findMany({
      where: { courseId },
      include: { lessons: { select: { id: true } } },
    }),
    prisma.quiz.findMany({
      where: { tenantId, courseId, status: AssessmentStatus.PUBLISHED },
      select: { id: true, title: true },
    }),
    prisma.assignment.findMany({
      where: { tenantId, courseId, status: AssessmentStatus.PUBLISHED },
      select: { id: true, title: true, passingScore: true },
    }),
  ]);

  const enrolled = Boolean(enrollment && enrollment.status !== EnrollmentStatus.CANCELLED);
  const lessonIds = sections.flatMap((s) => s.lessons.map((l) => l.id));
  const totalLessons = lessonIds.length;

  const completedLessonsCount =
    totalLessons > 0
      ? await prisma.lessonProgress.count({
          where: {
            tenantId,
            userId,
            lessonId: { in: lessonIds },
            status: LessonProgressStatus.COMPLETED,
          },
        })
      : 0;

  let passedQuizzesCount = 0;
  if (publishedQuizzes.length > 0) {
    const passedAttempts = await prisma.quizAttempt.findMany({
      where: {
        tenantId,
        userId,
        quizId: { in: publishedQuizzes.map((q) => q.id) },
        passed: true,
      },
      select: { quizId: true },
      distinct: ['quizId'],
    });
    passedQuizzesCount = passedAttempts.length;
  }

  let passedAssignmentsCount = 0;
  if (publishedAssignments.length > 0) {
    const submissions = await prisma.assignmentSubmission.findMany({
      where: {
        tenantId,
        userId,
        assignmentId: { in: publishedAssignments.map((a) => a.id) },
        status: SubmissionStatus.GRADED,
      },
      select: { assignmentId: true, score: true },
    });
    const submissionMap = new Map(submissions.map((s) => [s.assignmentId, s]));
    for (const assignment of publishedAssignments) {
      const sub = submissionMap.get(assignment.id);
      if (sub && sub.score !== null && sub.score >= assignment.passingScore) {
        passedAssignmentsCount += 1;
      }
    }
  }

  const unmetReasons: string[] = [];
  if (!enrolled) {
    unmetReasons.push('Active enrollment in the course is required');
  }
  if (totalLessons + publishedQuizzes.length + publishedAssignments.length === 0) {
    unmetReasons.push('Course has no completable lessons or assessments');
  }
  if (completedLessonsCount < totalLessons) {
    unmetReasons.push(
      `Complete all course lessons (${completedLessonsCount}/${totalLessons} completed)`
    );
  }
  if (passedQuizzesCount < publishedQuizzes.length) {
    unmetReasons.push(
      `Pass all published quizzes (${passedQuizzesCount}/${publishedQuizzes.length} passed)`
    );
  }
  if (passedAssignmentsCount < publishedAssignments.length) {
    unmetReasons.push(
      `Receive a passing grade on all published assignments (${passedAssignmentsCount}/${publishedAssignments.length} passed)`
    );
  }

  return {
    eligible: unmetReasons.length === 0,
    enrolled,
    totalLessons,
    completedLessons: completedLessonsCount,
    totalPublishedQuizzes: publishedQuizzes.length,
    passedQuizzes: passedQuizzesCount,
    totalPublishedAssignments: publishedAssignments.length,
    passedAssignments: passedAssignmentsCount,
    unmetReasons,
  };
}

export async function getCourseEligibility(req: Request, res: Response): Promise<Response> {
  const { courseId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;

  await assertCourseAndGradeAccess(courseId, req, { allowDraftForStaff: true });

  const [requirements, existingCertificate] = await Promise.all([
    evaluateCourseEligibility(tenantId, userId, courseId),
    prisma.certificate.findUnique({
      where: {
        tenantId_courseId_userId: { tenantId, courseId, userId },
      },
    }),
  ]);

  return sendSuccess(res, {
    eligible: requirements.eligible,
    existingCertificate,
    requirements,
  });
}

export async function issueCourseCertificate(req: Request, res: Response): Promise<Response> {
  const { courseId } = req.params;
  const tenantId = req.tenantId!;
  const userId = req.user!.id;

  const course = await assertCourseAndGradeAccess(courseId, req, {
    allowDraftForStaff: true,
  });

  const existing = await prisma.certificate.findUnique({
    where: {
      tenantId_courseId_userId: { tenantId, courseId, userId },
    },
  });

  if (existing) {
    if (existing.status === CertificateStatus.REVOKED) {
      throw AppError.forbidden('Your certificate for this course has been revoked');
    }
    return sendSuccess(res, {
      certificate: existing,
      idempotentReplay: true,
    });
  }

  const eligibility = await evaluateCourseEligibility(tenantId, userId, courseId);
  if (!eligibility.eligible) {
    throw AppError.badRequest(
      'Course completion requirements have not been met for certificate issuance',
      eligibility
    );
  }

  const tenant = await prisma.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { name: true },
  });

  const rawCode = crypto.randomBytes(6).toString('hex').toUpperCase();
  const verificationCode = `CERT-${rawCode.slice(0, 4)}-${rawCode.slice(4, 8)}-${rawCode.slice(8, 12)}`;
  const recipientName = `${req.user!.firstName} ${req.user!.lastName}`.trim();

  try {
    const certificate = await prisma.$transaction(async (tx) => {
      await tx.enrollment.updateMany({
        where: { tenantId, userId, courseId },
        data: {
          status: EnrollmentStatus.COMPLETED,
          completedAt: new Date(),
        },
      });

      const created = await tx.certificate.create({
        data: {
          tenantId,
          courseId,
          userId,
          verificationCode,
          recipientName,
          courseTitle: course.title,
          organizationName: tenant.name,
          status: CertificateStatus.ISSUED,
        },
      });

      await enqueueOutboxJob({
        tx,
        tenantId,
        queueName: 'certificates',
        jobName: 'CERTIFICATE_ISSUED',
        idempotencyKey: `cert-issued-${created.id}`,
        payload: {
          certificateId: created.id,
          verificationCode: created.verificationCode,
          courseId,
          userId,
        },
      });

      return created;
    });

    scheduleOutboxDrain();

    await createAuditEvent({
      tenantId,
      userId,
      action: 'CERTIFICATE_ISSUED',
      entityType: 'Certificate',
      entityId: certificate.id,
      metadata: {
        courseId,
        verificationCode: certificate.verificationCode,
      },
      ipAddress: req.ip,
    });

    return sendSuccess(
      res,
      {
        certificate,
        idempotentReplay: false,
      },
      201
    );
  } catch (err) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code: unknown }).code === 'P2002'
    ) {
      const concurrent = await prisma.certificate.findUnique({
        where: {
          tenantId_courseId_userId: { tenantId, courseId, userId },
        },
      });
      if (concurrent) {
        return sendSuccess(res, { certificate: concurrent, idempotentReplay: true });
      }
    }
    throw err;
  }
}

export async function listMyCertificates(req: Request, res: Response): Promise<Response> {
  assertLearnerOrStaff(req);
  const certificates = await prisma.certificate.findMany({
    where: {
      tenantId: req.tenantId!,
      userId: req.user!.id,
    },
    orderBy: { issuedAt: 'desc' },
    include: {
      course: { select: { id: true, title: true, slug: true } },
    },
  });

  return sendSuccess(res, certificates);
}

export async function listTenantCertificates(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  let courseFilter = undefined;

  if (req.tenantRole === TenantRole.TEACHER) {
    const scope = await getTeacherAssignedScope(tenantId, req.user!.id);
    courseFilter = buildTeacherCourseWhere(tenantId, req.user!.id, scope);
  } else {
    const coordGradeId = getCoordinatorGradeId(req);
    if (coordGradeId) {
      courseFilter = { gradeId: coordGradeId };
    }
  }

  const certificates = await prisma.certificate.findMany({
    where: {
      tenantId,
      ...(courseFilter ? { course: courseFilter } : {}),
    },
    orderBy: { issuedAt: 'desc' },
    include: {
      course: { select: { id: true, title: true } },
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  });

  return sendSuccess(res, certificates);
}

export async function revokeCertificate(req: Request, res: Response): Promise<Response> {
  const { certificateId } = req.params;
  const tenantId = req.tenantId!;
  const data = revokeCertificateSchema.parse(req.body);

  const existing = await prisma.certificate.findUnique({
    where: { id: certificateId },
  });

  if (!existing) {
    throw AppError.notFound('Certificate not found');
  }

  if (existing.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  const updated = await prisma.certificate.update({
    where: { id: existing.id },
    data: {
      status: CertificateStatus.REVOKED,
      revokedAt: new Date(),
      revokeReason: data.reason ?? 'Revoked by administrator',
    },
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'CERTIFICATE_REVOKED',
    entityType: 'Certificate',
    entityId: updated.id,
    metadata: { verificationCode: updated.verificationCode, reason: updated.revokeReason },
    ipAddress: req.ip,
  });

  return sendSuccess(res, updated);
}

/**
 * Public minimal verification endpoint: reveals ONLY approved non-PII certificate fields.
 */
export async function verifyCertificatePublic(req: Request, res: Response): Promise<Response> {
  const verificationCode = req.params.verificationCode?.trim().toUpperCase();
  if (!verificationCode) {
    throw AppError.badRequest('Verification code is required');
  }

  const cert = await prisma.certificate.findUnique({
    where: { verificationCode },
    select: {
      verificationCode: true,
      recipientName: true,
      courseTitle: true,
      organizationName: true,
      status: true,
      issuedAt: true,
      revokedAt: true,
    },
  });

  if (!cert) {
    throw AppError.notFound('Certificate verification code was not found');
  }

  return sendSuccess(res, {
    valid: cert.status === CertificateStatus.ISSUED,
    status: cert.status,
    verificationCode: cert.verificationCode,
    recipientName: cert.recipientName,
    courseTitle: cert.courseTitle,
    organizationName: cert.organizationName,
    issuedAt: cert.issuedAt,
    revokedAt: cert.revokedAt,
  });
}
