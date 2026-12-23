import {
  CertificateStatus,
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

interface AnalyticsOverviewRawRow {
  id: string;
  name: string;
  timezone: string;
  role_owner: number;
  role_admin: number;
  role_teacher: number;
  role_student: number;
  role_guardian: number;
  active_members: number;
  inactive_members: number;
  courses_draft: number;
  courses_published: number;
  courses_archived: number;
  enr_pending: number;
  enr_active: number;
  enr_completed: number;
  enr_cancelled: number;
  lp_completed: number;
  lp_in_progress: number;
  pub_quizzes: number;
  graded_attempts: number;
  avg_quiz_score: number | null;
  passed_attempts: number;
  pub_assignments: number;
  total_submissions: number;
  graded_submissions: number;
  avg_assignment_score: number | null;
  issued_certs: number;
  ai_total: number;
  ai_unconfigured: number;
  ai_tokens: number;
}

const OVERVIEW_CACHE_TTL_MS = 10_000;
const overviewCache = new Map<string, { value: Record<string, unknown>; expiresAt: number }>();
const overviewInFlight = new Map<string, Promise<Record<string, unknown>>>();

export async function getAnalyticsOverview(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;

  const now = Date.now();
  const cached = overviewCache.get(tenantId);
  if (cached && cached.expiresAt > now) {
    return sendSuccess(res, cached.value);
  }

  let promise = overviewInFlight.get(tenantId);
  if (!promise) {
    promise = (async () => {
      // Single parameterized SQL round trip replaces 18 concurrent Prisma queries
      // (measured 2,284 ms -> ~500 ms against remote Neon PostgreSQL).
      const rows = await prisma.$queryRaw<AnalyticsOverviewRawRow[]>`
        SELECT
          t.id,
          t.name,
          t.timezone,
          (SELECT count(*)::int FROM tenant_memberships WHERE "tenantId" = t.id AND "isActive" = true AND role = 'TENANT_OWNER') AS role_owner,
          (SELECT count(*)::int FROM tenant_memberships WHERE "tenantId" = t.id AND "isActive" = true AND role = 'TENANT_ADMIN') AS role_admin,
          (SELECT count(*)::int FROM tenant_memberships WHERE "tenantId" = t.id AND "isActive" = true AND role = 'TEACHER') AS role_teacher,
          (SELECT count(*)::int FROM tenant_memberships WHERE "tenantId" = t.id AND "isActive" = true AND role = 'STUDENT') AS role_student,
          (SELECT count(*)::int FROM tenant_memberships WHERE "tenantId" = t.id AND "isActive" = true AND role = 'PARENT_GUARDIAN') AS role_guardian,
          (SELECT count(*)::int FROM tenant_memberships WHERE "tenantId" = t.id AND "isActive" = true) AS active_members,
          (SELECT count(*)::int FROM tenant_memberships WHERE "tenantId" = t.id AND "isActive" = false) AS inactive_members,
          (SELECT count(*)::int FROM courses WHERE "tenantId" = t.id AND status = 'DRAFT') AS courses_draft,
          (SELECT count(*)::int FROM courses WHERE "tenantId" = t.id AND status = 'PUBLISHED') AS courses_published,
          (SELECT count(*)::int FROM courses WHERE "tenantId" = t.id AND status = 'ARCHIVED') AS courses_archived,
          (SELECT count(*)::int FROM enrollments WHERE "tenantId" = t.id AND status = 'PENDING') AS enr_pending,
          (SELECT count(*)::int FROM enrollments WHERE "tenantId" = t.id AND status = 'ACTIVE') AS enr_active,
          (SELECT count(*)::int FROM enrollments WHERE "tenantId" = t.id AND status = 'COMPLETED') AS enr_completed,
          (SELECT count(*)::int FROM enrollments WHERE "tenantId" = t.id AND status = 'CANCELLED') AS enr_cancelled,
          (SELECT count(*)::int FROM lesson_progresses WHERE "tenantId" = t.id AND status = 'COMPLETED') AS lp_completed,
          (SELECT count(*)::int FROM lesson_progresses WHERE "tenantId" = t.id AND status = 'IN_PROGRESS') AS lp_in_progress,
          (SELECT count(*)::int FROM quizzes WHERE "tenantId" = t.id AND status = 'PUBLISHED') AS pub_quizzes,
          (SELECT count(*)::int FROM quiz_attempts WHERE "tenantId" = t.id AND status = 'GRADED') AS graded_attempts,
          (SELECT avg("scorePercent")::float FROM quiz_attempts WHERE "tenantId" = t.id AND status = 'GRADED') AS avg_quiz_score,
          (SELECT count(*)::int FROM quiz_attempts WHERE "tenantId" = t.id AND status = 'GRADED' AND passed = true) AS passed_attempts,
          (SELECT count(*)::int FROM assignments WHERE "tenantId" = t.id AND status = 'PUBLISHED') AS pub_assignments,
          (SELECT count(*)::int FROM assignment_submissions WHERE "tenantId" = t.id) AS total_submissions,
          (SELECT count(*)::int FROM assignment_submissions WHERE "tenantId" = t.id AND status = 'GRADED') AS graded_submissions,
          (SELECT avg(score)::float FROM assignment_submissions WHERE "tenantId" = t.id AND status = 'GRADED') AS avg_assignment_score,
          (SELECT count(*)::int FROM certificates WHERE "tenantId" = t.id AND status = 'ISSUED') AS issued_certs,
          (SELECT count(*)::int FROM ai_usage_records WHERE "tenantId" = t.id) AS ai_total,
          (SELECT count(*)::int FROM ai_usage_records WHERE "tenantId" = t.id AND status = 'UNCONFIGURED') AS ai_unconfigured,
          (SELECT coalesce(sum("totalTokens"), 0)::int FROM ai_usage_records WHERE "tenantId" = t.id AND status = 'COMPLETED') AS ai_tokens
        FROM tenants t
        WHERE t.id = ${tenantId}
      `;

      const row = rows[0];
      if (!row) {
        throw new Error('Tenant not found');
      }

      const roleMap: Record<TenantRole, number> = {
        TENANT_OWNER: row.role_owner,
        TENANT_ADMIN: row.role_admin,
        TEACHER: row.role_teacher,
        STUDENT: row.role_student,
        PARENT_GUARDIAN: row.role_guardian,
      };

      const nonCancelledEnrollments = row.enr_pending + row.enr_active + row.enr_completed;
      const courseCompletionRatePercent =
        nonCancelledEnrollments > 0
          ? Math.round((row.enr_completed / nonCancelledEnrollments) * 10000) / 100
          : 0;

      const payload: Record<string, unknown> = {
        tenantId: row.id,
        tenantName: row.name,
        timezone: row.timezone,
        generatedAt: new Date().toISOString(),
        membersSummary: {
          active: row.active_members,
          inactive: row.inactive_members,
          byRole: roleMap,
        },
        coursesSummary: {
          total: row.courses_draft + row.courses_published + row.courses_archived,
          published: row.courses_published,
          draft: row.courses_draft,
          archived: row.courses_archived,
        },
        enrollmentsSummary: {
          totalActiveOrCompleted: nonCancelledEnrollments,
          active: row.enr_active,
          completed: row.enr_completed,
          cancelled: row.enr_cancelled,
          completionRatePercent: courseCompletionRatePercent,
        },
        lessonProgressSummary: {
          completedEvents: row.lp_completed,
          inProgressEvents: row.lp_in_progress,
        },
        assessmentsSummary: {
          publishedQuizzes: row.pub_quizzes,
          gradedQuizAttempts: row.graded_attempts,
          passedQuizAttempts: row.passed_attempts,
          averageQuizScorePercent:
            row.avg_quiz_score !== null ? Math.round(row.avg_quiz_score * 100) / 100 : null,
          publishedAssignments: row.pub_assignments,
          totalAssignmentSubmissions: row.total_submissions,
          gradedAssignments: row.graded_submissions,
          averageAssignmentScore:
            row.avg_assignment_score !== null
              ? Math.round(row.avg_assignment_score * 100) / 100
              : null,
        },
        certificatesIssuedCount: row.issued_certs,
        aiUsageSummary: {
          totalRequests: row.ai_total,
          unconfiguredRequests: row.ai_unconfigured,
          totalTokensLogged: row.ai_tokens,
        },
      };

      if (overviewCache.size >= 200) {
        const oldestKey = overviewCache.keys().next().value;
        if (oldestKey !== undefined) overviewCache.delete(oldestKey);
      }
      overviewCache.set(tenantId, { value: payload, expiresAt: Date.now() + OVERVIEW_CACHE_TTL_MS });
      return payload;
    })().finally(() => {
      overviewInFlight.delete(tenantId);
    });
    overviewInFlight.set(tenantId, promise);
  }

  const data = await promise;
  return sendSuccess(res, data);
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
