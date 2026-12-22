import bcrypt from 'bcryptjs';
import request from 'supertest';
import type { Express } from 'express';
import { prisma } from '../../src/utils/prisma.js';

export interface EphemeralSchoolFixture {
  tenantId: string;
  tenantName: string;
  grade5Id: string;
  grade6Id: string;
  class5CourseId: string;
  class6CourseId: string;
  class6LessonId: string;
  universalCourseId: string;
  platformAdminCookie: string;
  adminCookie: string;
  teacherCookie: string;
  teacherUserId: string;
  student5Cookie: string;
  student5UserId: string;
  student6Cookie: string;
  student6UserId: string;
  guardianCookie: string;
  guardianUserId: string;
  cleanup: () => Promise<void>;
}

export async function createEphemeralSchoolFixture(app: Express): Promise<EphemeralSchoolFixture> {
  const ts = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const passwordHash = await bcrypt.hash('Fixture1234!', 10);

  const platformRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@gmail.com', password: 'Admin1234!' });
  if (platformRes.status !== 200) {
    throw new Error(`Platform admin login failed: ${platformRes.status}`);
  }
  const platformAdminCookie = platformRes.headers['set-cookie'][0];

  const adminEmail = `qms.admin.${ts}@fixture.edu`;
  const teacherEmail = `qms.teacher.${ts}@fixture.edu`;
  const student5Email = `qms.student5.${ts}@fixture.edu`;
  const student6Email = `qms.student6.${ts}@fixture.edu`;
  const guardianEmail = `qms.guardian.${ts}@fixture.edu`;

  const starterPlan = await prisma.plan.findUnique({ where: { slug: 'enterprise-starter' } });
  const tenantName = 'Queen Mary School';

  const tenant = await prisma.tenant.create({
    data: {
      name: tenantName,
      slug: `qms-fixture-${ts}`,
      timezone: 'Asia/Kolkata',
      isActive: true,
      settings: {
        create: {
          primaryColor: '#1e3a8a',
          allowSelfEnrollment: false,
          allowTeacherRosterManagement: true,
          enableAiTutor: true,
          enableGuardianPortal: true,
        },
      },
      ...(starterPlan
        ? {
            subscription: {
              create: {
                planId: starterPlan.id,
                status: 'ACTIVE',
                currentPeriodStart: new Date(),
                currentPeriodEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
                provider: 'manual',
              },
            },
          }
        : {}),
    },
  });

  const [grade5, grade6] = await Promise.all([
    prisma.gradeLevel.create({
      data: { tenantId: tenant.id, name: 'Class 5', code: 'C5', orderIndex: 5, isActive: true },
    }),
    prisma.gradeLevel.create({
      data: { tenantId: tenant.id, name: 'Class 6', code: 'C6', orderIndex: 6, isActive: true },
    }),
  ]);

  const [adminUser, teacherUser, student5User, student6User, guardianUser] = await Promise.all([
    prisma.user.create({
      data: {
        email: adminEmail,
        passwordHash,
        firstName: 'School',
        lastName: 'Admin',
        isEmailVerified: true,
        isActive: true,
      },
    }),
    prisma.user.create({
      data: {
        email: teacherEmail,
        passwordHash,
        firstName: 'Sarah',
        lastName: 'Teacher',
        isEmailVerified: true,
        isActive: true,
      },
    }),
    prisma.user.create({
      data: {
        email: student5Email,
        passwordHash,
        firstName: 'Aarav',
        lastName: 'Class5',
        isEmailVerified: true,
        isActive: true,
      },
    }),
    prisma.user.create({
      data: {
        email: student6Email,
        passwordHash,
        firstName: 'Diya',
        lastName: 'Class6',
        isEmailVerified: true,
        isActive: true,
      },
    }),
    prisma.user.create({
      data: {
        email: guardianEmail,
        passwordHash,
        firstName: 'Meera',
        lastName: 'Guardian',
        isEmailVerified: true,
        isActive: true,
      },
    }),
  ]);

  await prisma.tenantMembership.createMany({
    data: [
      { tenantId: tenant.id, userId: adminUser.id, role: 'TENANT_ADMIN', isActive: true },
      { tenantId: tenant.id, userId: teacherUser.id, role: 'TEACHER', isActive: true },
      {
        tenantId: tenant.id,
        userId: student5User.id,
        role: 'STUDENT',
        gradeId: grade5.id,
        isActive: true,
      },
      {
        tenantId: tenant.id,
        userId: student6User.id,
        role: 'STUDENT',
        gradeId: grade6.id,
        isActive: true,
      },
      { tenantId: tenant.id, userId: guardianUser.id, role: 'PARENT_GUARDIAN', isActive: true },
    ],
  });

  await prisma.guardianLink.create({
    data: {
      tenantId: tenant.id,
      guardianUserId: guardianUser.id,
      studentUserId: student5User.id,
      relationship: 'MOTHER',
      status: 'VERIFIED',
      consentGranted: true,
      consentGrantedAt: new Date(),
      verifiedByUserId: adminUser.id,
      verifiedAt: new Date(),
      canViewProgress: true,
      canViewReleasedGrades: true,
      canViewCertificates: true,
    },
  });

  const c5 = await prisma.course.create({
    data: {
      tenantId: tenant.id,
      authorId: teacherUser.id,
      gradeId: grade5.id,
      title: 'Introduction to Scratch & Block Coding',
      slug: 'scratch-block-coding-grade5',
      summary: 'Class 5 Scratch programming',
      status: 'PUBLISHED',
      publishedAt: new Date(),
    },
  });

  const c6 = await prisma.course.create({
    data: {
      tenantId: tenant.id,
      authorId: teacherUser.id,
      gradeId: grade6.id,
      title: 'Python Foundations for Beginners',
      slug: 'python-foundations-grade6',
      summary: 'Class 6 Python fundamentals',
      status: 'PUBLISHED',
      publishedAt: new Date(),
      sections: {
        create: {
          title: 'Module 1',
          orderIndex: 1,
          lessons: {
            create: {
              title: 'Variables in Python',
              slug: `py-vars-${ts}`,
              type: 'TEXT',
              textContent: 'Variables store values in Python.',
              orderIndex: 1,
            },
          },
        },
      },
    },
    include: { sections: { include: { lessons: true } } },
  });

  const cUni = await prisma.course.create({
    data: {
      tenantId: tenant.id,
      authorId: teacherUser.id,
      gradeId: null,
      title: 'Digital Safety & School Cyber Ethics',
      slug: 'digital-safety-cyber-ethics',
      summary: 'Universal digital citizenship',
      status: 'PUBLISHED',
      publishedAt: new Date(),
    },
  });

  await prisma.enrollment.createMany({
    data: [
      { tenantId: tenant.id, userId: student5User.id, courseId: c5.id, status: 'ACTIVE' },
      { tenantId: tenant.id, userId: student5User.id, courseId: cUni.id, status: 'ACTIVE' },
      { tenantId: tenant.id, userId: student6User.id, courseId: c6.id, status: 'ACTIVE' },
      { tenantId: tenant.id, userId: student6User.id, courseId: cUni.id, status: 'ACTIVE' },
    ],
    skipDuplicates: true,
  });

  const loginAs = async (email: string) => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'Fixture1234!' });
    if (res.status !== 200) {
      throw new Error(`Fixture login failed for ${email}: ${res.status}`);
    }
    return res.headers['set-cookie'][0] as string;
  };

  const [adminCookie, teacherCookie, student5Cookie, student6Cookie, guardianCookie] =
    await Promise.all([
      loginAs(adminEmail),
      loginAs(teacherEmail),
      loginAs(student5Email),
      loginAs(student6Email),
      loginAs(guardianEmail),
    ]);

  const cleanup = async () => {
    await prisma.tenant.delete({ where: { id: tenant.id } }).catch(() => null);
    await prisma.user
      .deleteMany({
        where: {
          id: {
            in: [adminUser.id, teacherUser.id, student5User.id, student6User.id, guardianUser.id],
          },
        },
      })
      .catch(() => null);
  };

  return {
    tenantId: tenant.id,
    tenantName,
    grade5Id: grade5.id,
    grade6Id: grade6.id,
    class5CourseId: c5.id,
    class6CourseId: c6.id,
    class6LessonId: c6.sections[0].lessons[0].id,
    universalCourseId: cUni.id,
    platformAdminCookie,
    adminCookie,
    teacherCookie,
    teacherUserId: teacherUser.id,
    student5Cookie,
    student5UserId: student5User.id,
    student6Cookie,
    student6UserId: student6User.id,
    guardianCookie,
    guardianUserId: guardianUser.id,
    cleanup,
  };
}
