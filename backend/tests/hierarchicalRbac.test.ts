import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/utils/prisma.js';

const app = createApp();

describe('Six-Role School Hierarchy & Coordinator Grade Isolation', () => {
  let platformAdminCookie: string;
  let principalCookie: string;
  let coord5Cookie: string;
  let teacher5Cookie: string;
  let student6Cookie: string;
  let parentCookie: string;

  let schoolId: string;
  let grade5Id: string;
  let grade6Id: string;
  let grade6CourseId: string;

  let coord5MemberId: string;
  let teacher5MemberId: string;
  let student6MemberId: string;
  let limitedPlanId: string;

  const ts = Date.now();
  const principalEmail = `principal.${ts}@stmarks.edu`;
  const coord5Email = `coord5.${ts}@stmarks.edu`;
  const teacher5Email = `teacher5.${ts}@stmarks.edu`;
  const student6Email = `student6.${ts}@stmarks.edu`;
  const parentEmail = `parent5.${ts}@stmarks.edu`;
  const coordCreatedTeacherEmail = `c.teacher5.${ts}@stmarks.edu`;
  const coordCreatedStudentEmail = `c.student5.${ts}@stmarks.edu`;

  beforeAll(async () => {
    const platformRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@gmail.com', password: 'Admin1234!' });
    expect(platformRes.status).toBe(200);
    platformAdminCookie = platformRes.headers['set-cookie'][0];
  });

  afterAll(async () => {
    if (schoolId) {
      await prisma.tenant.delete({ where: { id: schoolId } }).catch(() => null);
    }
    if (limitedPlanId) {
      await prisma.plan.delete({ where: { id: limitedPlanId } }).catch(() => null);
    }
    const emails = [
      principalEmail,
      coord5Email,
      teacher5Email,
      student6Email,
      parentEmail,
      coordCreatedTeacherEmail,
      coordCreatedStudentEmail,
    ];
    await prisma.user.deleteMany({ where: { email: { in: emails } } }).catch(() => null);
  });

  it('1. Platform Admin atomically creates a school and assigns its TENANT_OWNER', async () => {
    const createRes = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformAdminCookie)
      .send({
        name: `St Marks School ${ts}`,
        slug: `st-marks-${ts}`,
        timezone: 'Asia/Kolkata',
        owner: {
          email: principalEmail,
          firstName: 'Rajesh',
          lastName: 'Verma',
          password: 'Principal1234!',
        },
      });

    expect(createRes.status).toBe(201);
    schoolId = createRes.body.data.tenant.id;
    expect(createRes.body.data.role).toBe('TENANT_OWNER');
    expect(createRes.body.data.owner.email).toBe(principalEmail);

    const principalLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: principalEmail, password: 'Principal1234!' });
    expect(principalLogin.status).toBe(200);
    principalCookie = principalLogin.headers['set-cookie'][0];

    const meRes = await request(app).get('/api/v1/auth/me').set('Cookie', principalCookie);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.activeTenant.id).toBe(schoolId);
    expect(meRes.body.data.activeTenant.role).toBe('TENANT_OWNER');

    // Non-platform-admin TENANT_OWNER cannot create another tenant
    const forbiddenCreate = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', principalCookie)
      .send({ name: 'Unauthorized School', slug: `unauth-${ts}` });
    expect(forbiddenCreate.status).toBe(403);
  });

  it('2. TENANT_OWNER creates grades, TENANT_ADMIN, TEACHER, STUDENT, and PARENT_GUARDIAN', async () => {
    const g5Res = await request(app)
      .post(`/api/v1/tenants/${schoolId}/grades`)
      .set('Cookie', principalCookie)
      .send({ name: 'Grade 5', code: 'G5', orderIndex: 5 });
    expect(g5Res.status).toBe(201);
    grade5Id = g5Res.body.data.id;

    const g6Res = await request(app)
      .post(`/api/v1/tenants/${schoolId}/grades`)
      .set('Cookie', principalCookie)
      .send({ name: 'Grade 6', code: 'G6', orderIndex: 6 });
    expect(g6Res.status).toBe(201);
    grade6Id = g6Res.body.data.id;

    const coordRes = await request(app)
      .post(`/api/v1/tenants/${schoolId}/members`)
      .set('Cookie', principalCookie)
      .send({
        email: coord5Email,
        firstName: 'Anita',
        lastName: 'Coordinator',
        password: 'Coord1234!',
        role: 'TENANT_ADMIN',
        gradeId: grade5Id,
        mustChangePassword: false,
      });
    expect(coordRes.status).toBe(201);
    coord5MemberId = coordRes.body.data.id;

    const coordLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: coord5Email, password: 'Coord1234!' });
    expect(coordLogin.status).toBe(200);
    coord5Cookie = coordLogin.headers['set-cookie'][0];

    const teacherRes = await request(app)
      .post(`/api/v1/tenants/${schoolId}/members`)
      .set('Cookie', principalCookie)
      .send({
        email: teacher5Email,
        firstName: 'Kiran',
        lastName: 'Teacher',
        password: 'Teacher1234!',
        role: 'TEACHER',
        gradeId: grade5Id,
        mustChangePassword: false,
      });
    expect(teacherRes.status).toBe(201);
    teacher5MemberId = teacherRes.body.data.id;

    const teacherLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: teacher5Email, password: 'Teacher1234!' });
    expect(teacherLogin.status).toBe(200);
    teacher5Cookie = teacherLogin.headers['set-cookie'][0];

    const st6Res = await request(app)
      .post(`/api/v1/tenants/${schoolId}/members`)
      .set('Cookie', principalCookie)
      .send({
        email: student6Email,
        firstName: 'Rohan',
        lastName: 'Grade6',
        password: 'Student1234!',
        role: 'STUDENT',
        gradeId: grade6Id,
        mustChangePassword: false,
      });
    expect(st6Res.status).toBe(201);
    student6MemberId = st6Res.body.data.id;

    const st6Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: student6Email, password: 'Student1234!' });
    expect(st6Login.status).toBe(200);
    student6Cookie = st6Login.headers['set-cookie'][0];

    const parentRes = await request(app)
      .post(`/api/v1/tenants/${schoolId}/members`)
      .set('Cookie', principalCookie)
      .send({
        email: parentEmail,
        firstName: 'Sita',
        lastName: 'Parent',
        password: 'Parent1234!',
        role: 'PARENT_GUARDIAN',
        mustChangePassword: false,
      });
    expect(parentRes.status).toBe(201);

    const parentLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: parentEmail, password: 'Parent1234!' });
    expect(parentLogin.status).toBe(200);
    parentCookie = parentLogin.headers['set-cookie'][0];

    const c6Res = await request(app)
      .post('/api/v1/courses')
      .set('Cookie', principalCookie)
      .send({
        title: `Grade 6 Math ${ts}`,
        slug: `g6-math-${ts}`,
        gradeId: grade6Id,
      });
    expect(c6Res.status).toBe(201);
    grade6CourseId = c6Res.body.data.id;
  });

  it('3. TENANT_ADMIN creates TEACHER/STUDENT in scope and is strictly blocked (403) from creating TENANT_ADMIN or TENANT_OWNER', async () => {
    const cTeacher = await request(app)
      .post(`/api/v1/tenants/${schoolId}/members`)
      .set('Cookie', coord5Cookie)
      .send({
        email: coordCreatedTeacherEmail,
        firstName: 'Neha',
        lastName: 'G5Teacher',
        password: 'Teacher1234!',
        role: 'TEACHER',
        gradeId: grade5Id,
        mustChangePassword: false,
      });
    expect(cTeacher.status).toBe(201);

    const cStudent = await request(app)
      .post(`/api/v1/tenants/${schoolId}/members`)
      .set('Cookie', coord5Cookie)
      .send({
        email: coordCreatedStudentEmail,
        firstName: 'Aarav',
        lastName: 'G5Student',
        password: 'Student1234!',
        role: 'STUDENT',
        gradeId: grade5Id,
        mustChangePassword: false,
      });
    expect(cStudent.status).toBe(201);

    // TENANT_ADMIN can NEVER create TENANT_ADMIN (even in own grade) or TENANT_OWNER
    for (const forbiddenRole of ['TENANT_ADMIN', 'TENANT_OWNER']) {
      const attempt = await request(app)
        .post(`/api/v1/tenants/${schoolId}/members`)
        .set('Cookie', coord5Cookie)
        .send({
          email: `bad.${forbiddenRole}.${ts}@stmarks.edu`,
          firstName: 'Forbidden',
          lastName: 'Role',
          role: forbiddenRole,
          gradeId: grade5Id,
        });
      expect(attempt.status).toBe(403);
    }

    // Blocked from promoting a teacher to TENANT_ADMIN or inviting TENANT_ADMIN
    const promoteAttempt = await request(app)
      .patch(`/api/v1/tenants/${schoolId}/members/${teacher5MemberId}`)
      .set('Cookie', coord5Cookie)
      .send({ role: 'TENANT_ADMIN' });
    expect(promoteAttempt.status).toBe(403);

    const inviteAdmin = await request(app)
      .post(`/api/v1/tenants/${schoolId}/invitations`)
      .set('Cookie', coord5Cookie)
      .send({ email: `invite.admin.${ts}@stmarks.edu`, role: 'TENANT_ADMIN' });
    expect(inviteAdmin.status).toBe(403);

    // Cross-grade restrictions for Grade Coordinator
    const crossGradePatch = await request(app)
      .patch(`/api/v1/tenants/${schoolId}/members/${student6MemberId}`)
      .set('Cookie', coord5Cookie)
      .send({ firstName: 'Hacked' });
    expect(crossGradePatch.status).toBe(403);

    const g6QuizAttempt = await request(app)
      .post('/api/v1/quizzes')
      .set('Cookie', coord5Cookie)
      .send({ courseId: grade6CourseId, title: 'Blocked G6 Quiz' });
    expect(g6QuizAttempt.status).toBe(403);

    expect(coord5MemberId).toBeDefined();
  });

  it('4. TEACHER, STUDENT, and PARENT_GUARDIAN are strictly blocked (403 Forbidden) from creating any users', async () => {
    const actorCookies = [teacher5Cookie, student6Cookie, parentCookie];
    const targetRoles = ['STUDENT', 'PARENT_GUARDIAN', 'TEACHER', 'TENANT_ADMIN'];

    for (const cookie of actorCookies) {
      for (const targetRole of targetRoles) {
        const res = await request(app)
          .post(`/api/v1/tenants/${schoolId}/members`)
          .set('Cookie', cookie)
          .send({
            email: `blocked.${targetRole}.${Date.now()}@stmarks.edu`,
            firstName: 'Blocked',
            lastName: 'User',
            role: targetRole,
            gradeId: grade5Id,
          });
        expect(res.status).toBe(403);
      }
    }
  });

  it('5. Enforces max_students seat limit when TENANT_ADMIN adds students', async () => {
    const activeStudents = await prisma.tenantMembership.count({
      where: { tenantId: schoolId, role: 'STUDENT', isActive: true },
    });

    const plan = await prisma.plan.create({
      data: {
        slug: `seat-cap-plan-${ts}`,
        name: `Seat Cap Plan ${ts}`,
        maxStudents: activeStudents,
        maxTeachers: 20,
        maxCourses: 20,
        entitlements: {
          create: [{ key: 'max_students', enabled: true, limitValue: activeStudents }],
        },
      },
    });
    limitedPlanId = plan.id;

    await prisma.tenantSubscription.update({
      where: { tenantId: schoolId },
      data: { planId: plan.id },
    });

    const overLimitRes = await request(app)
      .post(`/api/v1/tenants/${schoolId}/members`)
      .set('Cookie', coord5Cookie)
      .send({
        email: `overlimit.${ts}@stmarks.edu`,
        firstName: 'Over',
        lastName: 'Limit',
        role: 'STUDENT',
        gradeId: grade5Id,
      });
    expect(overLimitRes.status).toBe(403);
    expect(overLimitRes.body.error.code).toBe('ENTITLEMENT_LIMIT_REACHED');
  });
});
