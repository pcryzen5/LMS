import { EnrollmentStatus, Prisma } from '@prisma/client';
import { AppError } from '../utils/errors.js';
import { prisma } from '../utils/prisma.js';
import { getCachedTeacherScope } from '../utils/requestCache.js';

export interface TeacherAssignedScope {
  classIds: Set<string>;
  directCourseIds: Set<string>;
  subjectIdsByClassId: Map<string, Set<string>>;
  classSubjectPairs: Array<{ classId: string; subjectId: string }>;
  assignments: Array<{
    id: string;
    classId: string;
    subjectId: string;
    schoolClass: {
      id: string;
      name: string;
      section: string | null;
      classCode: string;
      academicYear: string | null;
      gradeId: string;
      grade: { id: string; name: string; code: string | null };
    };
    subject: {
      id: string;
      name: string;
      code: string;
    };
  }>;
}

export async function getTeacherAssignedScope(
  tenantId: string,
  teacherUserId: string
): Promise<TeacherAssignedScope> {
  return getCachedTeacherScope(`${tenantId}:${teacherUserId}`, async () => {
    const [rows, directCourseRows] = await Promise.all([
      prisma.classSubjectTeacher.findMany({
        where: {
          tenantId,
          teacherUserId,
          schoolClass: { isActive: true },
        },
        include: {
          schoolClass: {
            select: {
              id: true,
              name: true,
              section: true,
              classCode: true,
              academicYear: true,
              gradeId: true,
              grade: { select: { id: true, name: true, code: true } },
            },
          },
          subject: {
            select: {
              id: true,
              name: true,
              code: true,
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.courseTeacher.findMany({
        where: {
          tenantId,
          teacherUserId,
        },
        select: { courseId: true },
      }),
    ]);

    const classIds = new Set<string>();
    const directCourseIds = new Set<string>(directCourseRows.map((r) => r.courseId));
    const subjectIdsByClassId = new Map<string, Set<string>>();
    const classSubjectPairs: Array<{ classId: string; subjectId: string }> = [];

    for (const row of rows) {
      classIds.add(row.classId);
      let subjectSet = subjectIdsByClassId.get(row.classId);
      if (!subjectSet) {
        subjectSet = new Set<string>();
        subjectIdsByClassId.set(row.classId, subjectSet);
      }
      subjectSet.add(row.subjectId);
      classSubjectPairs.push({ classId: row.classId, subjectId: row.subjectId });
    }

    return {
      classIds,
      directCourseIds,
      subjectIdsByClassId,
      classSubjectPairs,
      assignments: rows,
    };
  });
}

/**
 * Builds a Prisma CourseWhereInput restricting a TEACHER strictly to:
 * 1) Courses directly assigned via CourseTeacher,
 * 2) Courses linked to a (classId, subjectId) assigned to that teacher via ClassSubjectTeacher,
 * 3) Class-wide courses (subjectId: null) for a classId assigned to that teacher (without explicit CourseTeacher overrides),
 * 4) Standalone courses (classId: null) authored by that teacher with no explicit CourseTeacher overrides.
 */
export function buildTeacherCourseWhere(
  tenantId: string,
  teacherUserId: string,
  scope: TeacherAssignedScope
): Prisma.CourseWhereInput {
  const orBranches: Prisma.CourseWhereInput[] = [
    { classId: null, authorId: teacherUserId, courseTeachers: { none: {} } },
  ];

  if (scope.directCourseIds.size > 0) {
    orBranches.push({
      id: { in: Array.from(scope.directCourseIds) },
    });
  }

  if (scope.classIds.size > 0) {
    orBranches.push({
      classId: { in: Array.from(scope.classIds) },
      subjectId: null,
      courseTeachers: { none: {} },
    });
  }

  for (const pair of scope.classSubjectPairs) {
    orBranches.push({
      classId: pair.classId,
      subjectId: pair.subjectId,
    });
  }

  return {
    tenantId,
    OR: orBranches,
  };
}

export async function assertTeacherCanAccessClass(
  tenantId: string,
  teacherUserId: string,
  classId: string,
  subjectId?: string | null
): Promise<void> {
  const [match, courseMatch] = await Promise.all([
    prisma.classSubjectTeacher.findFirst({
      where: {
        tenantId,
        classId,
        teacherUserId,
        ...(subjectId ? { subjectId } : {}),
      },
      select: { id: true },
    }),
    prisma.courseTeacher.findFirst({
      where: {
        tenantId,
        teacherUserId,
        course: {
          classId,
          ...(subjectId ? { subjectId } : {}),
        },
      },
      select: { id: true },
    }),
  ]);

  if (!match && !courseMatch) {
    throw AppError.forbidden(
      subjectId
        ? 'Access denied: you are not assigned to this class and subject'
        : 'Access denied: you are not assigned to this class'
    );
  }
}

export async function assertTeacherCanAccessCourse(
  tenantId: string,
  teacherUserId: string,
  course: {
    id: string;
    tenantId: string;
    authorId: string;
    classId?: string | null;
    subjectId?: string | null;
  }
): Promise<void> {
  if (course.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  const [directMatch, courseTeacherCount] = await Promise.all([
    prisma.courseTeacher.findUnique({
      where: {
        tenantId_courseId_teacherUserId: {
          tenantId,
          courseId: course.id,
          teacherUserId,
        },
      },
      select: { id: true },
    }),
    prisma.courseTeacher.count({
      where: { tenantId, courseId: course.id },
    }),
  ]);

  if (directMatch) {
    return;
  }

  if (course.classId) {
    if (course.subjectId) {
      const subjectMatch = await prisma.classSubjectTeacher.findFirst({
        where: {
          tenantId,
          classId: course.classId,
          subjectId: course.subjectId,
          teacherUserId,
        },
        select: { id: true },
      });
      if (subjectMatch) {
        return;
      }
      throw AppError.forbidden('Access denied: you are not assigned to this course');
    }

    if (courseTeacherCount === 0) {
      const classMatch = await prisma.classSubjectTeacher.findFirst({
        where: {
          tenantId,
          classId: course.classId,
          teacherUserId,
        },
        select: { id: true },
      });
      if (classMatch) {
        return;
      }
    }

    throw AppError.forbidden('Access denied: you are not assigned to this course');
  }

  if (courseTeacherCount === 0 && course.authorId === teacherUserId) {
    return;
  }

  throw AppError.forbidden(
    'Access denied: teachers can only access courses assigned to them'
  );
}

export async function getTeacherAuthorizedStudentIds(
  tenantId: string,
  teacherUserId: string,
  existingScope?: TeacherAssignedScope
): Promise<Set<string>> {
  const scope = existingScope ?? (await getTeacherAssignedScope(tenantId, teacherUserId));
  const classIdList = Array.from(scope.classIds);
  const courseWhere = buildTeacherCourseWhere(tenantId, teacherUserId, scope);

  const [classEnrollments, courseEnrollments] = await Promise.all([
    classIdList.length > 0
      ? prisma.classEnrollment.findMany({
          where: {
            tenantId,
            classId: { in: classIdList },
            status: { not: EnrollmentStatus.CANCELLED },
          },
          select: { studentUserId: true },
        })
      : Promise.resolve([]),
    prisma.enrollment.findMany({
      where: {
        tenantId,
        status: { not: EnrollmentStatus.CANCELLED },
        course: courseWhere,
      },
      select: { userId: true },
    }),
  ]);

  const studentIds = new Set<string>();
  for (const row of classEnrollments) {
    studentIds.add(row.studentUserId);
  }
  for (const row of courseEnrollments) {
    studentIds.add(row.userId);
  }

  return studentIds;
}

export async function assertTeacherCanAccessStudent(
  tenantId: string,
  teacherUserId: string,
  studentUserId: string,
  existingScope?: TeacherAssignedScope
): Promise<void> {
  const authorizedIds = await getTeacherAuthorizedStudentIds(
    tenantId,
    teacherUserId,
    existingScope
  );
  if (!authorizedIds.has(studentUserId)) {
    throw AppError.forbidden(
      'Access denied: teachers cannot view students from unassigned classes'
    );
  }
}
