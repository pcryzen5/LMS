import {
  CertificateStatus,
  EnrollmentStatus,
  GuardianLinkStatus,
  LessonProgressStatus,
  SubmissionStatus,
  TenantRole,
} from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import {
  assertCoordinatorGradeScope,
  assertTeacherCanManageGrade,
  assertTeacherRosterEnabled,
  getCoordinatorGradeId,
} from '../../middleware/tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const createGuardianLinkSchema = z.object({
  guardianUserId: z.string().uuid(),
  studentUserId: z.string().uuid(),
  relationship: z.string().min(2).max(60).trim().default('PARENT'),
  verifyImmediately: z.boolean().default(false),
  consentGranted: z.boolean().default(false),
  canViewProgress: z.boolean().default(true),
  canViewReleasedGrades: z.boolean().default(true),
  canViewCertificates: z.boolean().default(true),
  notes: z.string().max(500).optional().nullable(),
});

const updateGuardianLinkSchema = z.object({
  status: z.enum(['PENDING', 'VERIFIED', 'REVOKED']).optional(),
  consentGranted: z.boolean().optional(),
  canViewProgress: z.boolean().optional(),
  canViewReleasedGrades: z.boolean().optional(),
  canViewCertificates: z.boolean().optional(),
  relationship: z.string().min(2).max(60).trim().optional(),
  notes: z.string().max(500).optional().nullable(),
});

async function assertGuardianPortalEnabled(tenantId: string): Promise<void> {
  const settings = await prisma.tenantSettings.findUnique({
    where: { tenantId },
    select: { enableGuardianPortal: true },
  });
  if (!settings?.enableGuardianPortal) {
    throw AppError.forbidden('Guardian portal is not enabled for this organization');
  }
}

export async function listGuardianLinks(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { page, limit } = paginationSchema.parse(req.query);
  const skip = (page - 1) * limit;

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherRosterEnabled(tenantId);
  }

  const coordGradeId = getCoordinatorGradeId(req);
  const teacherGradeId =
    req.tenantRole === TenantRole.TEACHER ? req.membership?.gradeId ?? null : null;
  const scopedGradeId = coordGradeId ?? teacherGradeId;

  const where = {
    tenantId,
    ...(scopedGradeId
      ? {
          student: {
            memberships: {
              some: { tenantId, gradeId: scopedGradeId },
            },
          },
        }
      : {}),
  };

  const [total, links] = await Promise.all([
    prisma.guardianLink.count({ where }),
    prisma.guardianLink.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      include: {
        guardian: { select: { id: true, firstName: true, lastName: true, email: true } },
        student: { select: { id: true, firstName: true, lastName: true, email: true } },
        verifiedBy: { select: { id: true, firstName: true, lastName: true } },
      },
    }),
  ]);

  return sendSuccess(res, {
    links,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
}

export async function createGuardianLink(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const data = createGuardianLinkSchema.parse(req.body);

  if (data.guardianUserId === data.studentUserId) {
    throw AppError.badRequest('Guardian and student cannot be the same user');
  }

  const [guardianMembership, studentMembership] = await Promise.all([
    prisma.tenantMembership.findUnique({
      where: {
        tenantId_userId: { tenantId, userId: data.guardianUserId },
      },
    }),
    prisma.tenantMembership.findUnique({
      where: {
        tenantId_userId: { tenantId, userId: data.studentUserId },
      },
    }),
  ]);

  if (!guardianMembership || !guardianMembership.isActive) {
    throw AppError.badRequest('Guardian user does not belong actively to this organization');
  }
  if (guardianMembership.role !== TenantRole.PARENT_GUARDIAN) {
    throw AppError.badRequest('Target guardian user must have the PARENT_GUARDIAN role');
  }

  if (!studentMembership || !studentMembership.isActive) {
    throw AppError.badRequest('Student user does not belong actively to this organization');
  }
  if (studentMembership.role !== TenantRole.STUDENT) {
    throw AppError.badRequest('Target student user must have the STUDENT role');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherRosterEnabled(tenantId);
    await assertTeacherCanManageGrade(req, studentMembership.gradeId);
  } else {
    assertCoordinatorGradeScope(
      req,
      studentMembership.gradeId,
      'Grade coordinators can only link guardians to students in their assigned grade'
    );
  }

  const now = new Date();
  const isVerified = data.verifyImmediately && data.consentGranted;
  const status = isVerified ? GuardianLinkStatus.VERIFIED : GuardianLinkStatus.PENDING;

  const link = await prisma.guardianLink.upsert({
    where: {
      tenantId_guardianUserId_studentUserId: {
        tenantId,
        guardianUserId: data.guardianUserId,
        studentUserId: data.studentUserId,
      },
    },
    update: {
      relationship: data.relationship,
      status,
      consentGranted: data.consentGranted,
      consentGrantedAt: data.consentGranted ? now : null,
      verifiedByUserId: isVerified ? req.user!.id : null,
      verifiedAt: isVerified ? now : null,
      revokedAt: null,
      canViewProgress: data.canViewProgress,
      canViewReleasedGrades: data.canViewReleasedGrades,
      canViewCertificates: data.canViewCertificates,
      notes: data.notes ?? null,
    },
    create: {
      tenantId,
      guardianUserId: data.guardianUserId,
      studentUserId: data.studentUserId,
      relationship: data.relationship,
      status,
      consentGranted: data.consentGranted,
      consentGrantedAt: data.consentGranted ? now : null,
      verifiedByUserId: isVerified ? req.user!.id : null,
      verifiedAt: isVerified ? now : null,
      canViewProgress: data.canViewProgress,
      canViewReleasedGrades: data.canViewReleasedGrades,
      canViewCertificates: data.canViewCertificates,
      notes: data.notes ?? null,
    },
    include: {
      guardian: { select: { id: true, firstName: true, lastName: true, email: true } },
      student: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'GUARDIAN_LINK_CREATED',
    entityType: 'GuardianLink',
    entityId: link.id,
    metadata: {
      guardianUserId: data.guardianUserId,
      studentUserId: data.studentUserId,
      status: link.status,
      consentGranted: link.consentGranted,
    },
    ipAddress: req.ip,
  });

  return sendSuccess(res, link, 201);
}

export async function updateGuardianLink(req: Request, res: Response): Promise<Response> {
  const { linkId } = req.params;
  const tenantId = req.tenantId!;
  const data = updateGuardianLinkSchema.parse(req.body);

  const existing = await prisma.guardianLink.findUnique({ where: { id: linkId } });
  if (!existing) {
    throw AppError.notFound('Guardian link not found');
  }
  if (existing.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  const studentMembership = await prisma.tenantMembership.findUnique({
    where: { tenantId_userId: { tenantId, userId: existing.studentUserId } },
    select: { gradeId: true },
  });
  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherRosterEnabled(tenantId);
    await assertTeacherCanManageGrade(req, studentMembership?.gradeId ?? null);
  } else {
    assertCoordinatorGradeScope(
      req,
      studentMembership?.gradeId ?? null,
      'Grade coordinators can only update guardian links for students in their assigned grade'
    );
  }

  const nextConsent = data.consentGranted ?? existing.consentGranted;
  const nextStatus = (data.status as GuardianLinkStatus | undefined) ?? existing.status;

  if (nextStatus === GuardianLinkStatus.VERIFIED && !nextConsent) {
    throw AppError.badRequest('Cannot verify guardian link without granted consent');
  }

  const now = new Date();
  const updated = await prisma.guardianLink.update({
    where: { id: existing.id },
    data: {
      status: nextStatus,
      consentGranted: nextConsent,
      ...(data.consentGranted !== undefined
        ? { consentGrantedAt: data.consentGranted ? now : null }
        : {}),
      ...(nextStatus === GuardianLinkStatus.VERIFIED
        ? { verifiedByUserId: req.user!.id, verifiedAt: now, revokedAt: null }
        : {}),
      ...(nextStatus === GuardianLinkStatus.REVOKED ? { revokedAt: now } : {}),
      ...(data.canViewProgress !== undefined ? { canViewProgress: data.canViewProgress } : {}),
      ...(data.canViewReleasedGrades !== undefined
        ? { canViewReleasedGrades: data.canViewReleasedGrades }
        : {}),
      ...(data.canViewCertificates !== undefined
        ? { canViewCertificates: data.canViewCertificates }
        : {}),
      ...(data.relationship !== undefined ? { relationship: data.relationship } : {}),
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
    },
    include: {
      guardian: { select: { id: true, firstName: true, lastName: true, email: true } },
      student: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  });

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'GUARDIAN_LINK_UPDATED',
    entityType: 'GuardianLink',
    entityId: updated.id,
    metadata: { status: updated.status, consentGranted: updated.consentGranted },
    ipAddress: req.ip,
  });

  return sendSuccess(res, updated);
}

export async function listLinkedStudentsForGuardian(
  req: Request,
  res: Response
): Promise<Response> {
  const tenantId = req.tenantId!;
  await assertGuardianPortalEnabled(tenantId);

  const links = await prisma.guardianLink.findMany({
    where: {
      tenantId,
      guardianUserId: req.user!.id,
      status: GuardianLinkStatus.VERIFIED,
      consentGranted: true,
    },
    include: {
      student: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          memberships: {
            where: { tenantId },
            select: { grade: { select: { id: true, name: true } } },
          },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  const progressStudentIds = Array.from(
    new Set(links.filter((l) => l.canViewProgress).map((l) => l.studentUserId))
  );
  const certStudentIds = Array.from(
    new Set(links.filter((l) => l.canViewCertificates).map((l) => l.studentUserId))
  );

  const [enrollmentGroups, certificateGroups] = await Promise.all([
    progressStudentIds.length > 0
      ? prisma.enrollment.groupBy({
          by: ['userId'],
          where: {
            tenantId,
            userId: { in: progressStudentIds },
            status: { not: EnrollmentStatus.CANCELLED },
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    certStudentIds.length > 0
      ? prisma.certificate.groupBy({
          by: ['userId'],
          where: {
            tenantId,
            userId: { in: certStudentIds },
            status: CertificateStatus.ISSUED,
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);

  const enrollmentCountByUser = new Map(
    enrollmentGroups.map((row) => [row.userId, row._count._all])
  );
  const certificateCountByUser = new Map(
    certificateGroups.map((row) => [row.userId, row._count._all])
  );

  const items = links.map((link) => ({
    linkId: link.id,
    studentId: link.student.id,
    firstName: link.student.firstName,
    lastName: link.student.lastName,
    gradeName: link.student.memberships[0]?.grade?.name ?? null,
    relationship: link.relationship,
    permissions: {
      canViewProgress: link.canViewProgress,
      canViewReleasedGrades: link.canViewReleasedGrades,
      canViewCertificates: link.canViewCertificates,
    },
    enrolledCoursesCount: link.canViewProgress
      ? (enrollmentCountByUser.get(link.studentUserId) ?? 0)
      : null,
    certificatesCount: link.canViewCertificates
      ? (certificateCountByUser.get(link.studentUserId) ?? 0)
      : null,
  }));

  return sendSuccess(res, items);
}

export async function getLinkedStudentSummaryForGuardian(
  req: Request,
  res: Response
): Promise<Response> {
  const tenantId = req.tenantId!;
  const { studentId } = req.params;

  await assertGuardianPortalEnabled(tenantId);

  const link = await prisma.guardianLink.findUnique({
    where: {
      tenantId_guardianUserId_studentUserId: {
        tenantId,
        guardianUserId: req.user!.id,
        studentUserId: studentId,
      },
    },
    include: {
      student: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          memberships: {
            where: { tenantId },
            select: { grade: { select: { id: true, name: true } } },
          },
        },
      },
    },
  });

  if (!link || link.status !== GuardianLinkStatus.VERIFIED || !link.consentGranted) {
    throw AppError.forbidden(
      'Access denied: no verified and consented guardian link exists for this student'
    );
  }

  // Build strictly approved limited summary according to link permissions
  let courseProgress: Array<{
    courseId: string;
    courseTitle: string;
    enrollmentStatus: EnrollmentStatus;
    completedLessons: number;
    totalLessons: number;
    progressPercent: number;
  }> = [];

  if (link.canViewProgress) {
    const enrollments = await prisma.enrollment.findMany({
      where: {
        tenantId,
        userId: studentId,
        status: { not: EnrollmentStatus.CANCELLED },
      },
      include: {
        course: {
          select: {
            id: true,
            title: true,
            sections: {
              include: { lessons: { select: { id: true } } },
            },
          },
        },
      },
    });

    const allLessonIds = enrollments.flatMap((e) =>
      e.course.sections.flatMap((s) => s.lessons.map((l) => l.id))
    );
    const completedRows =
      allLessonIds.length > 0
        ? await prisma.lessonProgress.findMany({
            where: {
              tenantId,
              userId: studentId,
              lessonId: { in: allLessonIds },
              status: LessonProgressStatus.COMPLETED,
            },
            select: { lessonId: true },
          })
        : [];
    const completedSet = new Set(completedRows.map((r) => r.lessonId));

    courseProgress = enrollments.map((e) => {
      const lessonIds = e.course.sections.flatMap((s) => s.lessons.map((l) => l.id));
      const completedLessons = lessonIds.filter((id) => completedSet.has(id)).length;
      const totalLessons = lessonIds.length;
      return {
        courseId: e.course.id,
        courseTitle: e.course.title,
        enrollmentStatus: e.status,
        completedLessons,
        totalLessons,
        progressPercent:
          totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0,
      };
    });
  }

  let releasedQuizResults: Array<{
    quizTitle: string;
    courseTitle: string;
    attemptNumber: number;
    scorePercent: number | null;
    passed: boolean | null;
    submittedAt: Date | null;
  }> = [];

  let releasedAssignmentGrades: Array<{
    assignmentTitle: string;
    courseTitle: string;
    score: number | null;
    maxScore: number;
    feedback: string | null;
    gradedAt: Date | null;
  }> = [];

  if (link.canViewReleasedGrades) {
    const [quizAttempts, assignmentSubs] = await Promise.all([
      prisma.quizAttempt.findMany({
        where: {
          tenantId,
          userId: studentId,
          resultsReleased: true,
        },
        orderBy: { submittedAt: 'desc' },
        take: 20,
        select: {
          attemptNumber: true,
          scorePercent: true,
          passed: true,
          submittedAt: true,
          quiz: {
            select: {
              title: true,
              course: { select: { title: true } },
            },
          },
        },
      }),
      prisma.assignmentSubmission.findMany({
        where: {
          tenantId,
          userId: studentId,
          status: SubmissionStatus.GRADED,
        },
        orderBy: { gradedAt: 'desc' },
        take: 20,
        select: {
          score: true,
          feedback: true,
          gradedAt: true,
          assignment: {
            select: {
              title: true,
              maxScore: true,
              course: { select: { title: true } },
            },
          },
        },
      }),
    ]);

    releasedQuizResults = quizAttempts.map((a) => ({
      quizTitle: a.quiz.title,
      courseTitle: a.quiz.course.title,
      attemptNumber: a.attemptNumber,
      scorePercent: a.scorePercent,
      passed: a.passed,
      submittedAt: a.submittedAt,
    }));

    releasedAssignmentGrades = assignmentSubs.map((s) => ({
      assignmentTitle: s.assignment.title,
      courseTitle: s.assignment.course.title,
      score: s.score,
      maxScore: s.assignment.maxScore,
      feedback: s.feedback,
      gradedAt: s.gradedAt,
    }));
  }

  const certificates = link.canViewCertificates
    ? await prisma.certificate.findMany({
        where: {
          tenantId,
          userId: studentId,
          status: CertificateStatus.ISSUED,
        },
        orderBy: { issuedAt: 'desc' },
        select: {
          verificationCode: true,
          courseTitle: true,
          issuedAt: true,
        },
      })
    : [];

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'GUARDIAN_STUDENT_VIEWED',
    entityType: 'GuardianLink',
    entityId: link.id,
    metadata: { studentUserId: studentId },
    ipAddress: req.ip,
  });

  return sendSuccess(res, {
    student: {
      id: link.student.id,
      firstName: link.student.firstName,
      lastName: link.student.lastName,
      gradeName: link.student.memberships[0]?.grade?.name ?? null,
    },
    relationship: link.relationship,
    permissions: {
      canViewProgress: link.canViewProgress,
      canViewReleasedGrades: link.canViewReleasedGrades,
      canViewCertificates: link.canViewCertificates,
    },
    courseProgress,
    releasedQuizResults,
    releasedAssignmentGrades,
    certificates,
  });
}
