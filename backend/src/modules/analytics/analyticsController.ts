import {
  AiUsageStatus,
  AssessmentStatus,
  CertificateStatus,
  CourseStatus,
  EnrollmentStatus,
  LessonProgressStatus,
  QuizAttemptStatus,
  SubmissionStatus,
  TenantRole,
} from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import { createAuditEvent } from '../../services/auditService.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const analyticsListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  gradeId: z.string().uuid().optional(),
  search: z.string().max(100).optional(),
});

const exportQuerySchema = z.object({
  type: z.enum(['courses', 'students']).default('courses'),
});

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, carriage return)
 * before quoting for RFC 4180 CSV output.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export async function getAnalyticsOverview(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;

  const [
    tenant,
    memberRoleCounts,
    activeMembersCount,
    inactiveMembersCount,
    courseStatusCounts,
    enrollmentStatusCounts,
    completedLessonEvents,
    inProgressLessonEvents,
    publishedQuizzesCount,
    quizAttemptStats,
    passedQuizAttemptsCount,
    publishedAssignmentsCount,
    assignmentSubmissionCount,
    gradedAssignmentStats,
    certificatesIssuedCount,
    aiRequestsTotal,
    aiUnconfiguredCount,
    aiTokensAgg,
  ] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { id: true, name: true, timezone: true },
    }),
    prisma.tenantMembership.groupBy({
      by: ['role'],
      where: { tenantId, isActive: true },
      _count: { _all: true },
    }),
    prisma.tenantMembership.count({ where: { tenantId, isActive: true } }),
    prisma.tenantMembership.count({ where: { tenantId, isActive: false } }),
    prisma.course.groupBy({
      by: ['status'],
      where: { tenantId },
      _count: { _all: true },
    }),
    prisma.enrollment.groupBy({
      by: ['status'],
      where: { tenantId },
      _count: { _all: true },
    }),
    prisma.lessonProgress.count({
      where: { tenantId, status: LessonProgressStatus.COMPLETED },
    }),
    prisma.lessonProgress.count({
      where: { tenantId, status: LessonProgressStatus.IN_PROGRESS },
    }),
    prisma.quiz.count({ where: { tenantId, status: AssessmentStatus.PUBLISHED } }),
    prisma.quizAttempt.aggregate({
      where: { tenantId, status: QuizAttemptStatus.GRADED },
      _count: { _all: true },
      _avg: { scorePercent: true },
    }),
    prisma.quizAttempt.count({
      where: { tenantId, status: QuizAttemptStatus.GRADED, passed: true },
    }),
    prisma.assignment.count({ where: { tenantId, status: AssessmentStatus.PUBLISHED } }),
    prisma.assignmentSubmission.count({ where: { tenantId } }),
    prisma.assignmentSubmission.aggregate({
      where: { tenantId, status: SubmissionStatus.GRADED },
      _count: { _all: true },
      _avg: { score: true },
    }),
    prisma.certificate.count({ where: { tenantId, status: CertificateStatus.ISSUED } }),
    prisma.aiUsageRecord.count({ where: { tenantId } }),
    prisma.aiUsageRecord.count({ where: { tenantId, status: AiUsageStatus.UNCONFIGURED } }),
    prisma.aiUsageRecord.aggregate({
      where: { tenantId, status: AiUsageStatus.COMPLETED },
      _sum: { totalTokens: true },
    }),
  ]);

  const roleMap: Record<TenantRole, number> = {
    TENANT_OWNER: 0,
    TENANT_ADMIN: 0,
    TEACHER: 0,
    STUDENT: 0,
    PARENT_GUARDIAN: 0,
  };
  for (const r of memberRoleCounts) {
    roleMap[r.role] = r._count._all;
  }

  const courseMap: Record<CourseStatus, number> = {
    DRAFT: 0,
    PUBLISHED: 0,
    ARCHIVED: 0,
  };
  for (const c of courseStatusCounts) {
    courseMap[c.status] = c._count._all;
  }

  const enrollmentMap: Record<EnrollmentStatus, number> = {
    PENDING: 0,
    ACTIVE: 0,
    COMPLETED: 0,
    CANCELLED: 0,
  };
  for (const e of enrollmentStatusCounts) {
    enrollmentMap[e.status] = e._count._all;
  }

  const nonCancelledEnrollments =
    enrollmentMap.PENDING + enrollmentMap.ACTIVE + enrollmentMap.COMPLETED;
  const courseCompletionRatePercent =
    nonCancelledEnrollments > 0
      ? Math.round((enrollmentMap.COMPLETED / nonCancelledEnrollments) * 10000) / 100
      : 0;

  return sendSuccess(res, {
    tenantId: tenant.id,
    tenantName: tenant.name,
    timezone: tenant.timezone,
    generatedAt: new Date().toISOString(),
    membersSummary: {
      active: activeMembersCount,
      inactive: inactiveMembersCount,
      byRole: roleMap,
    },
    coursesSummary: {
      total: courseMap.DRAFT + courseMap.PUBLISHED + courseMap.ARCHIVED,
      published: courseMap.PUBLISHED,
      draft: courseMap.DRAFT,
      archived: courseMap.ARCHIVED,
    },
    enrollmentsSummary: {
      totalActiveOrCompleted: nonCancelledEnrollments,
      active: enrollmentMap.ACTIVE,
      completed: enrollmentMap.COMPLETED,
      cancelled: enrollmentMap.CANCELLED,
      completionRatePercent: courseCompletionRatePercent,
    },
    lessonProgressSummary: {
      completedEvents: completedLessonEvents,
      inProgressEvents: inProgressLessonEvents,
    },
    assessmentsSummary: {
      publishedQuizzes: publishedQuizzesCount,
      gradedQuizAttempts: quizAttemptStats._count._all,
      passedQuizAttempts: passedQuizAttemptsCount,
      averageQuizScorePercent:
        quizAttemptStats._avg.scorePercent !== null
          ? Math.round(quizAttemptStats._avg.scorePercent * 100) / 100
          : null,
      publishedAssignments: publishedAssignmentsCount,
      totalAssignmentSubmissions: assignmentSubmissionCount,
      gradedAssignments: gradedAssignmentStats._count._all,
      averageAssignmentScore:
        gradedAssignmentStats._avg.score !== null
          ? Math.round(gradedAssignmentStats._avg.score * 100) / 100
          : null,
    },
    certificatesIssuedCount,
    aiUsageSummary: {
      totalRequests: aiRequestsTotal,
      unconfiguredRequests: aiUnconfiguredCount,
      totalTokensLogged: aiTokensAgg._sum.totalTokens ?? 0,
    },
  });
}

async function buildCourseAnalyticsRows(
  tenantId: string,
  skip: number,
  take: number
) {
  const [total, courses] = await Promise.all([
    prisma.course.count({ where: { tenantId } }),
    prisma.course.findMany({
      where: { tenantId },
      orderBy: [{ orderIndex: 'asc' }, { createdAt: 'desc' }],
      skip,
      take,
      include: {
        grade: { select: { id: true, name: true } },
        _count: {
          select: { quizzes: true, assignments: true, certificates: true },
        },
      },
    }),
  ]);

  const courseIds = courses.map((c) => c.id);
  const [enrollmentsByCourse, completedByCourse, quizAvgByCourse, pendingGrading] =
    courseIds.length > 0
      ? await Promise.all([
          prisma.enrollment.groupBy({
            by: ['courseId'],
            where: {
              tenantId,
              courseId: { in: courseIds },
              status: { not: EnrollmentStatus.CANCELLED },
            },
            _count: { _all: true },
          }),
          prisma.enrollment.groupBy({
            by: ['courseId'],
            where: {
              tenantId,
              courseId: { in: courseIds },
              status: EnrollmentStatus.COMPLETED,
            },
            _count: { _all: true },
          }),
          prisma.quizAttempt.findMany({
            where: {
              tenantId,
              status: QuizAttemptStatus.GRADED,
              quiz: { courseId: { in: courseIds } },
            },
            select: {
              scorePercent: true,
              quiz: { select: { courseId: true } },
            },
          }),
          prisma.assignmentSubmission.findMany({
            where: {
              tenantId,
              status: { in: [SubmissionStatus.SUBMITTED, SubmissionStatus.RESUBMITTED] },
              assignment: { courseId: { in: courseIds } },
            },
            select: {
              assignment: { select: { courseId: true } },
            },
          }),
        ])
      : [[], [], [], []];

  const enrolledMap = new Map(enrollmentsByCourse.map((e) => [e.courseId, e._count._all]));
  const completedMap = new Map(completedByCourse.map((e) => [e.courseId, e._count._all]));

  const quizScoreBuckets = new Map<string, { sum: number; count: number }>();
  for (const q of quizAvgByCourse) {
    if (q.scorePercent === null) continue;
    const bucket = quizScoreBuckets.get(q.quiz.courseId) ?? { sum: 0, count: 0 };
    bucket.sum += q.scorePercent;
    bucket.count += 1;
    quizScoreBuckets.set(q.quiz.courseId, bucket);
  }

  const pendingMap = new Map<string, number>();
  for (const p of pendingGrading) {
    pendingMap.set(p.assignment.courseId, (pendingMap.get(p.assignment.courseId) ?? 0) + 1);
  }

  const items = courses.map((c) => {
    const enrolled = enrolledMap.get(c.id) ?? 0;
    const completed = completedMap.get(c.id) ?? 0;
    const quizBucket = quizScoreBuckets.get(c.id);
    return {
      courseId: c.id,
      title: c.title,
      status: c.status,
      gradeName: c.grade?.name ?? 'All Grades',
      enrolledCount: enrolled,
      completedCount: completed,
      completionRatePercent:
        enrolled > 0 ? Math.round((completed / enrolled) * 10000) / 100 : 0,
      avgQuizScorePercent:
        quizBucket && quizBucket.count > 0
          ? Math.round((quizBucket.sum / quizBucket.count) * 100) / 100
          : null,
      pendingGradingCount: pendingMap.get(c.id) ?? 0,
      certificatesCount: c._count.certificates,
    };
  });

  return { total, items };
}

async function buildStudentAnalyticsRows(
  tenantId: string,
  skip: number,
  take: number,
  gradeId?: string,
  search?: string
) {
  const where = {
    tenantId,
    role: TenantRole.STUDENT,
    ...(gradeId ? { gradeId } : {}),
    ...(search
      ? {
          user: {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' as const } },
              { lastName: { contains: search, mode: 'insensitive' as const } },
              { email: { contains: search, mode: 'insensitive' as const } },
            ],
          },
        }
      : {}),
  };

  const [total, memberships] = await Promise.all([
    prisma.tenantMembership.count({ where }),
    prisma.tenantMembership.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      skip,
      take,
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
        grade: { select: { id: true, name: true } },
      },
    }),
  ]);

  const userIds = memberships.map((m) => m.userId);
  const [enrollments, completedLessons, quizAttempts, certificates] =
    userIds.length > 0
      ? await Promise.all([
          prisma.enrollment.findMany({
            where: {
              tenantId,
              userId: { in: userIds },
              status: { not: EnrollmentStatus.CANCELLED },
            },
            select: { userId: true, status: true },
          }),
          prisma.lessonProgress.groupBy({
            by: ['userId'],
            where: {
              tenantId,
              userId: { in: userIds },
              status: LessonProgressStatus.COMPLETED,
            },
            _count: { _all: true },
          }),
          prisma.quizAttempt.findMany({
            where: {
              tenantId,
              userId: { in: userIds },
              status: QuizAttemptStatus.GRADED,
            },
            select: { userId: true, scorePercent: true },
          }),
          prisma.certificate.groupBy({
            by: ['userId'],
            where: {
              tenantId,
              userId: { in: userIds },
              status: CertificateStatus.ISSUED,
            },
            _count: { _all: true },
          }),
        ])
      : [[], [], [], []];

  const lessonCountMap = new Map(completedLessons.map((l) => [l.userId, l._count._all]));
  const certCountMap = new Map(certificates.map((c) => [c.userId, c._count._all]));

  const enrollBucket = new Map<string, { total: number; completed: number }>();
  for (const e of enrollments) {
    const b = enrollBucket.get(e.userId) ?? { total: 0, completed: 0 };
    b.total += 1;
    if (e.status === EnrollmentStatus.COMPLETED) b.completed += 1;
    enrollBucket.set(e.userId, b);
  }

  const quizBucket = new Map<string, { sum: number; count: number }>();
  for (const q of quizAttempts) {
    if (q.scorePercent === null) continue;
    const b = quizBucket.get(q.userId) ?? { sum: 0, count: 0 };
    b.sum += q.scorePercent;
    b.count += 1;
    quizBucket.set(q.userId, b);
  }

  const items = memberships.map((m) => {
    const eb = enrollBucket.get(m.userId) ?? { total: 0, completed: 0 };
    const qb = quizBucket.get(m.userId);
    return {
      userId: m.userId,
      studentName: `${m.user.firstName} ${m.user.lastName}`.trim(),
      email: m.user.email,
      gradeName: m.grade?.name ?? 'Unassigned',
      isActive: m.isActive,
      enrolledCourses: eb.total,
      completedCourses: eb.completed,
      completedLessons: lessonCountMap.get(m.userId) ?? 0,
      avgQuizScorePercent:
        qb && qb.count > 0 ? Math.round((qb.sum / qb.count) * 100) / 100 : null,
      certificatesEarned: certCountMap.get(m.userId) ?? 0,
    };
  });

  return { total, items };
}

export async function getCourseAnalytics(req: Request, res: Response): Promise<Response> {
  const { page, limit } = analyticsListSchema.parse(req.query);
  const skip = (page - 1) * limit;
  const { total, items } = await buildCourseAnalyticsRows(req.tenantId!, skip, limit);

  return sendSuccess(res, {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
}

export async function getStudentAnalytics(req: Request, res: Response): Promise<Response> {
  const { page, limit, gradeId, search } = analyticsListSchema.parse(req.query);
  const skip = (page - 1) * limit;
  const { total, items } = await buildStudentAnalyticsRows(
    req.tenantId!,
    skip,
    limit,
    gradeId,
    search
  );

  return sendSuccess(res, {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
}

export async function exportAnalyticsCsv(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const { type } = exportQuerySchema.parse(req.query);
  const maxExportRows = 500;

  let lines: string[] = [];

  if (type === 'courses') {
    const { items } = await buildCourseAnalyticsRows(tenantId, 0, maxExportRows);
    const headers = [
      'Course Title',
      'Status',
      'Grade',
      'Enrolled',
      'Completed',
      'Completion Rate (%)',
      'Average Quiz Score (%)',
      'Pending Grading',
      'Certificates Issued',
    ];
    lines = [
      headers.map(sanitizeCsvCell).join(','),
      ...items.map((r) =>
        [
          r.title,
          r.status,
          r.gradeName,
          r.enrolledCount,
          r.completedCount,
          r.completionRatePercent,
          r.avgQuizScorePercent ?? 'N/A',
          r.pendingGradingCount,
          r.certificatesCount,
        ]
          .map(sanitizeCsvCell)
          .join(',')
      ),
    ];
  } else {
    const { items } = await buildStudentAnalyticsRows(tenantId, 0, maxExportRows);
    const headers = [
      'Student Name',
      'Email',
      'Grade',
      'Active',
      'Enrolled Courses',
      'Completed Courses',
      'Completed Lessons',
      'Average Quiz Score (%)',
      'Certificates Earned',
    ];
    lines = [
      headers.map(sanitizeCsvCell).join(','),
      ...items.map((r) =>
        [
          r.studentName,
          r.email,
          r.gradeName,
          r.isActive ? 'Yes' : 'No',
          r.enrolledCourses,
          r.completedCourses,
          r.completedLessons,
          r.avgQuizScorePercent ?? 'N/A',
          r.certificatesEarned,
        ]
          .map(sanitizeCsvCell)
          .join(',')
      ),
    ];
  }

  await createAuditEvent({
    tenantId,
    userId: req.user!.id,
    action: 'ANALYTICS_CSV_EXPORTED',
    entityType: 'TenantAnalytics',
    entityId: tenantId,
    metadata: { type, rowCount: lines.length - 1 },
    ipAddress: req.ip,
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="learnsphere-analytics-${type}.csv"`
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');

  return res.status(200).send(lines.join('\r\n'));
}
