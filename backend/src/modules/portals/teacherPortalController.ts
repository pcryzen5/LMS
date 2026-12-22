import {
  CertificateStatus,
  EnrollmentStatus,
  LessonProgressStatus,
  Prisma,
  SubmissionStatus,
  TenantRole,
  VideoStatus,
} from '@prisma/client';
import { Request, Response } from 'express';
import { z } from 'zod';
import { getCoordinatorGradeId } from '../../middleware/tenancy.js';
import {
  assertTeacherCanAccessClass,
  buildTeacherCourseWhere,
  getTeacherAssignedScope,
} from '../../services/teacherScopeService.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const teacherOverviewQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  classId: z.string().uuid().optional(),
  mineOnly: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

export async function getTeacherOverview(req: Request, res: Response): Promise<Response> {
  const tenantId = req.tenantId!;
  const query = teacherOverviewQuerySchema.parse(req.query);
  const skip = (query.page - 1) * query.limit;

  const isTeacher = req.tenantRole === TenantRole.TEACHER;
  const coordGradeId = getCoordinatorGradeId(req);

  let teacherScope = null;
  if (isTeacher) {
    if (query.classId) {
      await assertTeacherCanAccessClass(tenantId, req.user!.id, query.classId);
    }
    teacherScope = await getTeacherAssignedScope(tenantId, req.user!.id);
  }

  // Build assigned classes summary
  const scopedClassesRaw = await prisma.schoolClass.findMany({
    where: {
      tenantId,
      isActive: true,
      ...(query.classId ? { id: query.classId } : {}),
      ...(coordGradeId ? { gradeId: coordGradeId } : {}),
      ...(isTeacher
        ? {
            subjectTeachers: {
              some: {
                tenantId,
                teacherUserId: req.user!.id,
              },
            },
          }
        : {}),
    },
    orderBy: [{ grade: { orderIndex: 'asc' } }, { name: 'asc' }],
    include: {
      grade: { select: { id: true, name: true, code: true } },
      subjectTeachers: {
        include: {
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      },
      _count: {
        select: {
          enrollments: { where: { status: { not: EnrollmentStatus.CANCELLED } } },
          courses: true,
        },
      },
    },
  });

  const assignedClassIds = scopedClassesRaw.map((c) => c.id);

  const assignedClassStudentsRaw =
    assignedClassIds.length > 0
      ? await prisma.classEnrollment.findMany({
          where: {
            tenantId,
            classId: { in: assignedClassIds },
            status: { not: EnrollmentStatus.CANCELLED },
          },
          orderBy: { enrolledAt: 'desc' },
          take: 100,
          include: {
            student: { select: { id: true, firstName: true, lastName: true, email: true } },
            schoolClass: {
              select: {
                id: true,
                name: true,
                section: true,
                grade: { select: { id: true, name: true } },
              },
            },
          },
        })
      : [];

  let courseWhere: Prisma.CourseWhereInput;
  if (isTeacher && teacherScope) {
    const baseTeacherWhere = buildTeacherCourseWhere(tenantId, req.user!.id, teacherScope);
    const andClauses: Prisma.CourseWhereInput[] = [baseTeacherWhere];
    if (query.classId) {
      andClauses.push({ classId: query.classId });
    }
    if (query.mineOnly) {
      andClauses.push({ authorId: req.user!.id });
    }
    courseWhere = andClauses.length === 1 ? baseTeacherWhere : { AND: andClauses };
  } else {
    courseWhere = {
      tenantId,
      ...(coordGradeId ? { gradeId: coordGradeId } : {}),
      ...(query.classId ? { classId: query.classId } : {}),
      ...(query.mineOnly ? { authorId: req.user!.id } : {}),
    };
  }

  const courses = await prisma.course.findMany({
    where: courseWhere,
    orderBy: [{ orderIndex: 'asc' }, { createdAt: 'desc' }],
    take: 50,
    include: {
      grade: { select: { id: true, name: true, code: true } },
      schoolClass: { select: { id: true, name: true, section: true, classCode: true } },
      subject: { select: { id: true, name: true, code: true } },
      sections: {
        include: {
          lessons: { select: { id: true } },
        },
      },
      _count: {
        select: { enrollments: true, quizzes: true, assignments: true },
      },
    },
  });

  const courseIds = courses.map((c) => c.id);

  const videoWhere: Prisma.VideoAssetWhereInput = isTeacher
    ? {
        tenantId,
        ...(query.mineOnly
          ? { uploadedById: req.user!.id }
          : {
              OR: [
                { uploadedById: req.user!.id },
                ...(courseIds.length > 0 ? [{ courseId: { in: courseIds } }] : []),
              ],
            }),
      }
    : {
        tenantId,
        ...(query.mineOnly ? { uploadedById: req.user!.id } : {}),
      };

  const [
    pendingSubmissionsTotal,
    pendingSubmissions,
    enrollmentsTotal,
    enrollments,
    upcomingDeadlines,
    recentVideos,
    videoErrorsCount,
    completedEnrollmentsByCourse,
    certificatesByCourse,
    certificateUsers,
  ] = await Promise.all([
    courseIds.length > 0
      ? prisma.assignmentSubmission.count({
          where: {
            tenantId,
            status: { in: [SubmissionStatus.SUBMITTED, SubmissionStatus.RESUBMITTED] },
            assignment: { courseId: { in: courseIds } },
          },
        })
      : Promise.resolve(0),
    courseIds.length > 0
      ? prisma.assignmentSubmission.findMany({
          where: {
            tenantId,
            status: { in: [SubmissionStatus.SUBMITTED, SubmissionStatus.RESUBMITTED] },
            assignment: { courseId: { in: courseIds } },
          },
          orderBy: { submittedAt: 'asc' },
          skip,
          take: query.limit,
          include: {
            user: { select: { id: true, firstName: true, lastName: true, email: true } },
            assignment: {
              select: {
                id: true,
                title: true,
                maxScore: true,
                course: { select: { id: true, title: true } },
              },
            },
          },
        })
      : Promise.resolve([]),
    courseIds.length > 0
      ? prisma.enrollment.count({
          where: {
            tenantId,
            courseId: { in: courseIds },
            status: { not: EnrollmentStatus.CANCELLED },
          },
        })
      : Promise.resolve(0),
    courseIds.length > 0
      ? prisma.enrollment.findMany({
          where: {
            tenantId,
            courseId: { in: courseIds },
            status: { not: EnrollmentStatus.CANCELLED },
          },
          orderBy: { enrolledAt: 'desc' },
          skip,
          take: query.limit,
          include: {
            user: { select: { id: true, firstName: true, lastName: true, email: true } },
            course: { select: { id: true, title: true } },
          },
        })
      : Promise.resolve([]),
    courseIds.length > 0
      ? prisma.assignment.findMany({
          where: {
            tenantId,
            courseId: { in: courseIds },
            status: 'PUBLISHED',
            dueDate: { gte: new Date() },
          },
          orderBy: { dueDate: 'asc' },
          take: 10,
          select: {
            id: true,
            title: true,
            dueDate: true,
            course: { select: { id: true, title: true } },
          },
        })
      : Promise.resolve([]),
    prisma.videoAsset.findMany({
      where: videoWhere,
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        title: true,
        status: true,
        isReadyToStream: true,
        errorMessage: true,
        createdAt: true,
        course: { select: { id: true, title: true } },
      },
    }),
    prisma.videoAsset.count({
      where: {
        ...videoWhere,
        status: VideoStatus.ERROR,
      },
    }),
    courseIds.length > 0
      ? prisma.enrollment.groupBy({
          by: ['courseId'],
          where: {
            tenantId,
            courseId: { in: courseIds },
            status: EnrollmentStatus.COMPLETED,
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    courseIds.length > 0
      ? prisma.certificate.groupBy({
          by: ['courseId'],
          where: {
            tenantId,
            courseId: { in: courseIds },
            status: CertificateStatus.ISSUED,
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    courseIds.length > 0
      ? prisma.certificate.groupBy({
          by: ['userId'],
          where: {
            tenantId,
            courseId: { in: courseIds },
            status: CertificateStatus.ISSUED,
          },
        })
      : Promise.resolve([]),
  ]);

  const completedMap = new Map(
    completedEnrollmentsByCourse.map((row) => [row.courseId, row._count._all])
  );
  const certificatesByCourseMap = new Map(
    certificatesByCourse.map((row) => [row.courseId, row._count._all])
  );
  const certificatesIssuedCount = certificatesByCourse.reduce(
    (sum, row) => sum + row._count._all,
    0
  );
  const studentsWithCertificatesCount = certificateUsers.length;

  const lessonIdsByCourse = new Map<string, string[]>();
  for (const c of courses) {
    lessonIdsByCourse.set(
      c.id,
      c.sections.flatMap((s) => s.lessons.map((l) => l.id))
    );
  }

  const studentUserIds = Array.from(new Set(enrollments.map((e) => e.userId)));
  const allRelevantLessonIds = Array.from(
    new Set(enrollments.flatMap((e) => lessonIdsByCourse.get(e.courseId) || []))
  );

  const completedProgressRows =
    studentUserIds.length > 0 && allRelevantLessonIds.length > 0
      ? await prisma.lessonProgress.findMany({
          where: {
            tenantId,
            userId: { in: studentUserIds },
            lessonId: { in: allRelevantLessonIds },
            status: LessonProgressStatus.COMPLETED,
          },
          select: { userId: true, lessonId: true },
        })
      : [];

  const completedByUser = new Map<string, Set<string>>();
  for (const row of completedProgressRows) {
    let set = completedByUser.get(row.userId);
    if (!set) {
      set = new Set();
      completedByUser.set(row.userId, set);
    }
    set.add(row.lessonId);
  }

  const assignedClasses = scopedClassesRaw.map((c) => {
    const mySubjects = isTeacher
      ? c.subjectTeachers
          .filter((st) => st.teacherUserId === req.user!.id)
          .map((st) => st.subject)
      : Array.from(new Map(c.subjectTeachers.map((st) => [st.subject.id, st.subject])).values());

    return {
      id: c.id,
      name: c.name,
      section: c.section,
      classCode: c.classCode,
      grade: c.grade,
      mySubjects,
      studentCount: c._count.enrollments,
      courseCount: c._count.courses,
    };
  });

  const assignedStudents = assignedClassStudentsRaw.map((row) => ({
    enrollmentId: row.id,
    studentUserId: row.studentUserId,
    studentName: `${row.student.firstName} ${row.student.lastName}`.trim(),
    studentEmail: row.student.email,
    classId: row.schoolClass.id,
    className: row.schoolClass.name,
    section: row.schoolClass.section,
    gradeName: row.schoolClass.grade.name,
    enrolledAt: row.enrolledAt,
  }));

  const courseSummaries = courses.map((c) => {
    const lessonCount = c.sections.reduce((acc, s) => acc + s.lessons.length, 0);
    const completedCount = completedMap.get(c.id) ?? 0;
    const enrolledCount = c._count.enrollments;
    return {
      id: c.id,
      title: c.title,
      status: c.status,
      grade: c.grade,
      schoolClass: c.schoolClass,
      subject: c.subject,
      sectionCount: c.sections.length,
      lessonCount,
      quizCount: c._count.quizzes,
      assignmentCount: c._count.assignments,
      enrolledCount,
      completedCount,
      certificatesEarnedCount: certificatesByCourseMap.get(c.id) || 0,
      completionRatePercent:
        enrolledCount > 0 ? Math.round((completedCount / enrolledCount) * 10000) / 100 : 0,
    };
  });

  const studentProgress = enrollments.map((e) => {
    const courseLessons = lessonIdsByCourse.get(e.courseId) || [];
    const userCompleted = completedByUser.get(e.userId);
    const completedLessons = userCompleted
      ? courseLessons.filter((lid) => userCompleted.has(lid)).length
      : 0;
    const totalLessons = courseLessons.length;
    return {
      enrollmentId: e.id,
      userId: e.userId,
      studentName: `${e.user.firstName} ${e.user.lastName}`.trim(),
      studentEmail: e.user.email,
      courseId: e.courseId,
      courseTitle: e.course.title,
      enrollmentStatus: e.status,
      completedLessons,
      totalLessons,
      progressPercent:
        totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0,
      enrolledAt: e.enrolledAt,
    };
  });

  return sendSuccess(res, {
    assignedClasses,
    students: assignedStudents,
    courses: courseSummaries,
    gradingQueue: {
      items: pendingSubmissions.map((s) => ({
        submissionId: s.id,
        assignmentId: s.assignment.id,
        assignmentTitle: s.assignment.title,
        maxScore: s.assignment.maxScore,
        courseId: s.assignment.course.id,
        courseTitle: s.assignment.course.title,
        studentName: `${s.user.firstName} ${s.user.lastName}`.trim(),
        studentEmail: s.user.email,
        status: s.status,
        isLate: s.isLate,
        submittedAt: s.submittedAt,
      })),
      total: pendingSubmissionsTotal,
      page: query.page,
      limit: query.limit,
    },
    studentProgress: {
      items: studentProgress,
      total: enrollmentsTotal,
      page: query.page,
      limit: query.limit,
    },
    upcomingDeadlines,
    recentVideos,
    videoErrorsCount,
    certificatesIssuedCount,
    studentsWithCertificatesCount,
  });
}
