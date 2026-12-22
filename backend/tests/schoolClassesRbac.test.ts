import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import {
  ConsoleEmailAdapter,
  getEmailProvider,
  setEmailProvider,
  TestEmailAdapter,
} from '../src/integrations/email/index.js';
import { prisma } from '../src/utils/prisma.js';

const app = createApp();

describe('Multi-Tenant School Model: 6 Roles, Grades 1–10, 5 Subjects, Classes, Co-Teachers & Scoping', () => {
  const ts = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  let platformAdminCookie: string;
  let ownerCookie: string;
  let adminCookie: string;
  let mathLeadCookie: string;
  let mathCoTeacherCookie: string;
  let scienceTeacherCookie: string;
  let grade8TeacherCookie: string;
  let student5ManualCookie: string;
  let student8Cookie: string;
  let parentCookie: string;

  let schoolAId: string;
  let schoolBId: string;
  let existingOwnerUserId: string;

  let grade5Id: string;
  let grade8Id: string;
  let mathSubjectId: string;
  let scienceSubjectId: string;
  let class5AId: string;
  let class8AId: string;
  let g5MathCourseId: string;
  let g5ScienceCourseId: string;
  let g8MathCourseId: string;
  let g5MathAssignmentId: string;
  let g8MathAssignmentId: string;

  let mathLeadUserId: string;
  let mathCoTeacherUserId: string;
  let scienceTeacherUserId: string;
  let grade8TeacherUserId: string;
  let student5ManualUserId: string;
  let student5EmailInviteUserId: string;
  let student8UserId: string;
  let student8MemberId: string;

  const createdEmails: string[] = [];
  const trackEmail = (email: string) => {
    createdEmails.push(email.toLowerCase());
    return email.toLowerCase();
  };

  beforeAll(async () => {
    setEmailProvider(new TestEmailAdapter());

    const platformRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@gmail.com', password: 'Admin1234!' });
    expect(platformRes.status).toBe(200);
    platformAdminCookie = platformRes.headers['set-cookie'][0];
  });

  afterAll(async () => {
    setEmailProvider(new TestEmailAdapter());
    for (const id of [schoolAId, schoolBId]) {
      if (id) {
        await prisma.tenant.delete({ where: { id } }).catch(() => null);
      }
    }
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } }).catch(() => null);
    }
  });

  it('1. Platform Admin assigns TENANT_OWNER on creation (both newly created owner and existing user)', async () => {
    // 1a. Create School A with a newly created TENANT_OWNER account
    const newOwnerEmail = trackEmail(`owner.new.${ts}@oakridge.edu`);
    const createSchoolA = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformAdminCookie)
      .send({
        name: `Oakridge International ${ts}`,
        slug: `oakridge-${ts}`,
        timezone: 'Asia/Kolkata',
        owner: {
          email: newOwnerEmail,
          firstName: 'Vikram',
          lastName: 'Owner',
          password: 'OwnerPass123!',
        },
      });

    expect(createSchoolA.status).toBe(201);
    schoolAId = createSchoolA.body.data.tenant.id;
    expect(createSchoolA.body.data.role).toBe('TENANT_OWNER');
    expect(createSchoolA.body.data.owner.email).toBe(newOwnerEmail);

    // Upgrade School A to enterprise-starter so we can create multiple teachers/courses freely
    const assignPlan = await request(app)
      .put(`/api/v1/platform/tenants/${schoolAId}/subscription`)
      .set('Cookie', platformAdminCookie)
      .send({
        planSlug: 'enterprise-starter',
        status: 'ACTIVE',
        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      });
    expect(assignPlan.status).toBe(200);

    // 1b. Register an existing user first, then Platform Admin assigns School B directly to that existing user
    const existingOwnerEmail = trackEmail(`owner.existing.${ts}@oakridge.edu`);
    const regExisting = await request(app).post('/api/v1/auth/register').send({
      email: existingOwnerEmail,
      password: 'ExistingOwner123!',
      firstName: 'Meera',
      lastName: 'ExistingOwner',
    });
    expect(regExisting.status).toBe(201);
    existingOwnerUserId = regExisting.body.data.user.id;

    // Platform users lookup returns the existing user for the UI picker
    const usersLookup = await request(app)
      .get(`/api/v1/platform/users?search=${encodeURIComponent(existingOwnerEmail)}`)
      .set('Cookie', platformAdminCookie);
    expect(usersLookup.status).toBe(200);
    expect(
      usersLookup.body.data.users.some((u: { id: string }) => u.id === existingOwnerUserId)
    ).toBe(true);

    const createSchoolB = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformAdminCookie)
      .send({
        name: `Riverdale Academy ${ts}`,
        slug: `riverdale-${ts}`,
        ownerUserId: existingOwnerUserId,
      });
    expect(createSchoolB.status).toBe(201);
    schoolBId = createSchoolB.body.data.tenant.id;
    expect(createSchoolB.body.data.owner.id).toBe(existingOwnerUserId);

    // Verify School A's TENANT_OWNER logs in with active session scoped to School A
    const ownerLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: newOwnerEmail, password: 'OwnerPass123!' });
    expect(ownerLogin.status).toBe(200);
    ownerCookie = ownerLogin.headers['set-cookie'][0];
  });

  it('2. Enforces strict 6-role user creation: TENANT_OWNER vs TENANT_ADMIN vs blocked TEACHER/STUDENT/PARENT_GUARDIAN', async () => {
    // TENANT_OWNER creates TENANT_ADMIN
    const adminEmail = trackEmail(`admin.${ts}@oakridge.edu`);
    const createAdminRes = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/members`)
      .set('Cookie', ownerCookie)
      .send({
        email: adminEmail,
        firstName: 'Nisha',
        lastName: 'SchoolAdmin',
        password: 'SchoolAdmin123!',
        role: 'TENANT_ADMIN',
        mustChangePassword: false,
      });
    expect(createAdminRes.status).toBe(201);
    expect(createAdminRes.body.data.role).toBe('TENANT_ADMIN');

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'SchoolAdmin123!' });
    expect(adminLogin.status).toBe(200);
    adminCookie = adminLogin.headers['set-cookie'][0];

    // TENANT_ADMIN CANNOT create TENANT_ADMIN or TENANT_OWNER (403 Forbidden)
    for (const disallowed of ['TENANT_ADMIN', 'TENANT_OWNER']) {
      const blocked = await request(app)
        .post(`/api/v1/tenants/${schoolAId}/members`)
        .set('Cookie', adminCookie)
        .send({
          email: trackEmail(`disallowed.${disallowed}.${ts}@oakridge.edu`),
          firstName: 'No',
          lastName: 'Escalation',
          password: 'Password123!',
          role: disallowed,
        });
      expect(blocked.status).toBe(403);
    }

    // TENANT_ADMIN CAN create TEACHER, STUDENT, and PARENT_GUARDIAN
    const mathLeadEmail = trackEmail(`math.lead.${ts}@oakridge.edu`);
    const mathCoEmail = trackEmail(`math.co.${ts}@oakridge.edu`);
    const sciTeacherEmail = trackEmail(`sci.teacher.${ts}@oakridge.edu`);
    const g8TeacherEmail = trackEmail(`g8.teacher.${ts}@oakridge.edu`);
    const parentUserEmail = trackEmail(`parent.${ts}@oakridge.edu`);

    const [t1, t2, t3, t4, p1] = await Promise.all([
      request(app).post(`/api/v1/tenants/${schoolAId}/members`).set('Cookie', adminCookie).send({
        email: mathLeadEmail,
        firstName: 'Priya',
        lastName: 'MathLead',
        password: 'Teacher123!',
        role: 'TEACHER',
        mustChangePassword: false,
      }),
      request(app).post(`/api/v1/tenants/${schoolAId}/members`).set('Cookie', adminCookie).send({
        email: mathCoEmail,
        firstName: 'Arjun',
        lastName: 'MathCo',
        password: 'Teacher123!',
        role: 'TEACHER',
        mustChangePassword: false,
      }),
      request(app).post(`/api/v1/tenants/${schoolAId}/members`).set('Cookie', adminCookie).send({
        email: sciTeacherEmail,
        firstName: 'Ritu',
        lastName: 'Science',
        password: 'Teacher123!',
        role: 'TEACHER',
        mustChangePassword: false,
      }),
      request(app).post(`/api/v1/tenants/${schoolAId}/members`).set('Cookie', adminCookie).send({
        email: g8TeacherEmail,
        firstName: 'Dev',
        lastName: 'Grade8',
        password: 'Teacher123!',
        role: 'TEACHER',
        mustChangePassword: false,
      }),
      request(app).post(`/api/v1/tenants/${schoolAId}/members`).set('Cookie', adminCookie).send({
        email: parentUserEmail,
        firstName: 'Suresh',
        lastName: 'Parent',
        password: 'Parent123!',
        role: 'PARENT_GUARDIAN',
        mustChangePassword: false,
      }),
    ]);

    expect(t1.status).toBe(201);
    expect(t2.status).toBe(201);
    expect(t3.status).toBe(201);
    expect(t4.status).toBe(201);
    expect(p1.status).toBe(201);

    mathLeadUserId = t1.body.data.user.id;
    mathCoTeacherUserId = t2.body.data.user.id;
    scienceTeacherUserId = t3.body.data.user.id;
    grade8TeacherUserId = t4.body.data.user.id;

    const loginAs = async (email: string, password: string) => {
      const res = await request(app).post('/api/v1/auth/login').send({ email, password });
      expect(res.status).toBe(200);
      return res.headers['set-cookie'][0] as string;
    };

    [mathLeadCookie, mathCoTeacherCookie, scienceTeacherCookie, grade8TeacherCookie, parentCookie] =
      await Promise.all([
        loginAs(mathLeadEmail, 'Teacher123!'),
        loginAs(mathCoEmail, 'Teacher123!'),
        loginAs(sciTeacherEmail, 'Teacher123!'),
        loginAs(g8TeacherEmail, 'Teacher123!'),
        loginAs(parentUserEmail, 'Parent123!'),
      ]);
  });

  it('3. TENANT_ADMIN bootstraps Grades 1–10 and 5 Subjects, creates classes, and assigns multiple teachers per subject', async () => {
    const gradesRes = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/grades/bootstrap`)
      .set('Cookie', adminCookie)
      .send({});
    expect(gradesRes.status).toBe(201);
    expect(gradesRes.body.data.count).toBe(10);

    const g5 = gradesRes.body.data.grades.find((g: { code: string }) => g.code === 'G5');
    const g8 = gradesRes.body.data.grades.find((g: { code: string }) => g.code === 'G8');
    expect(g5).toBeDefined();
    expect(g8).toBeDefined();
    grade5Id = g5.id;
    grade8Id = g8.id;

    const subjectsRes = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/subjects/bootstrap`)
      .set('Cookie', adminCookie)
      .send({});
    expect(subjectsRes.status).toBe(201);
    expect(subjectsRes.body.data.count).toBe(5);

    const mathSubj = subjectsRes.body.data.subjects.find((s: { code: string }) => s.code === 'MATH');
    const sciSubj = subjectsRes.body.data.subjects.find((s: { code: string }) => s.code === 'SCI');
    expect(mathSubj).toBeDefined();
    expect(sciSubj).toBeDefined();
    mathSubjectId = mathSubj.id;
    scienceSubjectId = sciSubj.id;

    // Create Grade 5 - Section A and Grade 8 - Section A
    const c5ARes = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/classes`)
      .set('Cookie', adminCookie)
      .send({
        name: 'Grade 5 - Section A',
        section: 'A',
        gradeId: grade5Id,
        academicYear: '2026-2027',
      });
    expect(c5ARes.status).toBe(201);
    class5AId = c5ARes.body.data.id;

    const c8ARes = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/classes`)
      .set('Cookie', adminCookie)
      .send({
        name: 'Grade 8 - Section A',
        section: 'A',
        gradeId: grade8Id,
        academicYear: '2026-2027',
      });
    expect(c8ARes.status).toBe(201);
    class8AId = c8ARes.body.data.id;

    // Assign TWO teachers (mathLead + mathCoTeacher) to Mathematics in Grade 5 - Section A + auto-create course
    const assignMath5A = await request(app)
      .put(`/api/v1/tenants/${schoolAId}/classes/${class5AId}/subjects/${mathSubjectId}/teachers`)
      .set('Cookie', adminCookie)
      .send({
        teacherUserIds: [mathLeadUserId, mathCoTeacherUserId],
        createCourseIfMissing: true,
      });
    expect(assignMath5A.status).toBe(200);
    expect(assignMath5A.body.data.teachers).toHaveLength(2);

    // Assign Science teacher to Science in Grade 5 - Section A
    const assignSci5A = await request(app)
      .put(`/api/v1/tenants/${schoolAId}/classes/${class5AId}/subjects/${scienceSubjectId}/teachers`)
      .set('Cookie', adminCookie)
      .send({
        teacherUserIds: [scienceTeacherUserId],
        createCourseIfMissing: true,
      });
    expect(assignSci5A.status).toBe(200);
    expect(assignSci5A.body.data.teachers).toHaveLength(1);

    // Assign Grade 8 teacher to Mathematics in Grade 8 - Section A
    const assignMath8A = await request(app)
      .put(`/api/v1/tenants/${schoolAId}/classes/${class8AId}/subjects/${mathSubjectId}/teachers`)
      .set('Cookie', adminCookie)
      .send({
        teacherUserIds: [grade8TeacherUserId],
        createCourseIfMissing: true,
      });
    expect(assignMath8A.status).toBe(200);

    // Verify class detail lists both co-teachers under Mathematics
    const detail5A = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/classes/${class5AId}`)
      .set('Cookie', adminCookie);
    expect(detail5A.status).toBe(200);
    const mathGroup = detail5A.body.data.subjectAssignments.find(
      (g: { subject: { id: string } }) => g.subject.id === mathSubjectId
    );
    expect(mathGroup.teachers).toHaveLength(2);

    g5MathCourseId = detail5A.body.data.courses.find(
      (c: { subjectId: string }) => c.subjectId === mathSubjectId
    ).id;
    g5ScienceCourseId = detail5A.body.data.courses.find(
      (c: { subjectId: string }) => c.subjectId === scienceSubjectId
    ).id;

    const detail8A = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/classes/${class8AId}`)
      .set('Cookie', adminCookie);
    expect(detail8A.status).toBe(200);
    g8MathCourseId = detail8A.body.data.courses[0].id;

    // Teacher cannot create classes or assign teachers (403 Forbidden)
    const teacherCreateClass = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/classes`)
      .set('Cookie', mathLeadCookie)
      .send({ name: 'Unauthorized Class', gradeId: grade5Id });
    expect(teacherCreateClass.status).toBe(403);

    const teacherAssignAttempt = await request(app)
      .put(`/api/v1/tenants/${schoolAId}/classes/${class5AId}/subjects/${mathSubjectId}/teachers`)
      .set('Cookie', mathLeadCookie)
      .send({ teacherUserIds: [mathLeadUserId] });
    expect(teacherAssignAttempt.status).toBe(403);
  });

  it('4. Supports both manual and email student class enrollment without exposing secrets in logs', async () => {
    // 4a. TENANT_ADMIN creates a Grade 5 student and manually enrolls them in Grade 5 - Section A
    const manualStudentEmail = trackEmail(`student5.manual.${ts}@oakridge.edu`);
    const createStudent5 = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/members`)
      .set('Cookie', adminCookie)
      .send({
        email: manualStudentEmail,
        firstName: 'Aarav',
        lastName: 'Manual5',
        password: 'StudentManual123!',
        role: 'STUDENT',
        gradeId: grade5Id,
        mustChangePassword: false,
      });
    expect(createStudent5.status).toBe(201);
    student5ManualUserId = createStudent5.body.data.user.id;

    const manualEnrollRes = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/classes/${class5AId}/enrollments`)
      .set('Cookie', adminCookie)
      .send({ studentUserId: student5ManualUserId });
    expect(manualEnrollRes.status).toBe(201);
    expect(manualEnrollRes.body.data.enrollment.enrollmentMethod).toBe('MANUAL');
    expect(manualEnrollRes.body.data.emailDelivery).toBeNull();

    const st5Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: manualStudentEmail, password: 'StudentManual123!' });
    expect(st5Login.status).toBe(200);
    student5ManualCookie = st5Login.headers['set-cookie'][0];

    // 4b. TENANT_ADMIN enrolls a student via class-joining email with temporary credentials
    const testAdapter = getEmailProvider() as TestEmailAdapter;
    testAdapter.clear();

    const emailInviteAddr = trackEmail(`student5.email.${ts}@oakridge.edu`);
    const secretTempPassword = `TempJoinSecret99!`;
    const emailEnrollRes = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/classes/${class5AId}/enroll-email`)
      .set('Cookie', adminCookie)
      .send({
        email: emailInviteAddr,
        firstName: 'Diya',
        lastName: 'Invited5',
        password: secretTempPassword,
      });

    expect(emailEnrollRes.status).toBe(201);
    expect(emailEnrollRes.body.data.enrollment.enrollmentMethod).toBe('EMAIL_INVITE');
    expect(emailEnrollRes.body.data.emailDelivery.sent).toBe(true);
    student5EmailInviteUserId = emailEnrollRes.body.data.student.id;

    const sentEmail = testAdapter.getLastEmail();
    expect(sentEmail).toBeDefined();
    expect(sentEmail!.to).toBe(emailInviteAddr);
    expect(sentEmail!.subject).toContain('Grade 5 - Section A');
    expect(sentEmail!.text).toContain(secretTempPassword);

    // Invited student can immediately sign in using the emailed credentials
    const invitedLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: emailInviteAddr, password: secretTempPassword });
    expect(invitedLogin.status).toBe(200);
    expect(invitedLogin.body.data.user.mustChangePassword).toBe(true);

    // Verify ConsoleEmailAdapter logs delivery cleanly WITHOUT exposing password or PII in stdout
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const consoleAdapter = new ConsoleEmailAdapter();
      await consoleAdapter.sendEmail({
        to: emailInviteAddr,
        subject: 'Classroom Join Check',
        text: `Secret password: ${secretTempPassword}`,
        html: `<p>Secret password: ${secretTempPassword}</p>`,
      });
      const loggedOutput = consoleSpy.mock.calls.map((c) => String(c[0])).join('\n');
      expect(loggedOutput).toContain('email_dispatched_local_console');
      expect(loggedOutput).not.toContain(secretTempPassword);
      expect(loggedOutput).not.toContain(emailInviteAddr);
    } finally {
      consoleSpy.mockRestore();
    }

    // 4c. TENANT_OWNER creates a Grade 8 student linked directly to Grade 8 - Section A on creation
    const student8Email = trackEmail(`student8.${ts}@oakridge.edu`);
    const createStudent8 = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/members`)
      .set('Cookie', ownerCookie)
      .send({
        email: student8Email,
        firstName: 'Rohan',
        lastName: 'Grade8',
        password: 'Student8Pass!',
        role: 'STUDENT',
        classId: class8AId,
        mustChangePassword: false,
      });
    expect(createStudent8.status).toBe(201);
    expect(createStudent8.body.data.enrolledClassId).toBe(class8AId);
    student8UserId = createStudent8.body.data.user.id;
    student8MemberId = createStudent8.body.data.id;

    const st8Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: student8Email, password: 'Student8Pass!' });
    expect(st8Login.status).toBe(200);
    student8Cookie = st8Login.headers['set-cookie'][0];

    // TEACHER, STUDENT, and PARENT_GUARDIAN are blocked (403) from enrolling students in classes AND creating users
    for (const restrictedCookie of [mathLeadCookie, student5ManualCookie, parentCookie]) {
      const blockedClassEnroll = await request(app)
        .post(`/api/v1/tenants/${schoolAId}/classes/${class5AId}/enrollments`)
        .set('Cookie', restrictedCookie)
        .send({ studentUserId: student5ManualUserId });
      expect(blockedClassEnroll.status).toBe(403);

      const blockedUserCreate = await request(app)
        .post(`/api/v1/tenants/${schoolAId}/members`)
        .set('Cookie', restrictedCookie)
        .send({
          email: `nope.${Date.now()}@oakridge.edu`,
          firstName: 'Nope',
          lastName: 'Blocked',
          role: 'STUDENT',
        });
      expect(blockedUserCreate.status).toBe(403);
    }
  });

  it('5. Strictly scopes TEACHER visibility to assigned classes & subjects and returns 403 outside scope', async () => {
    // Create assignments + student submissions in Grade 5 Math AND Grade 8 Math to test gradingQueue & studentProgress isolation
    const [a5Res, a8Res] = await Promise.all([
      request(app).post('/api/v1/assignments').set('Cookie', mathLeadCookie).send({
        courseId: g5MathCourseId,
        title: 'Grade 5A Fractions Worksheet',
        description: 'Solve 5 fraction questions',
        status: 'PUBLISHED',
      }),
      request(app).post('/api/v1/assignments').set('Cookie', grade8TeacherCookie).send({
        courseId: g8MathCourseId,
        title: 'Grade 8A Linear Equations Lab',
        description: 'Solve linear equations',
        status: 'PUBLISHED',
      }),
    ]);
    expect(a5Res.status).toBe(201);
    expect(a8Res.status).toBe(201);
    g5MathAssignmentId = a5Res.body.data.id;
    g8MathAssignmentId = a8Res.body.data.id;

    await request(app)
      .post(`/api/v1/assignments/${g5MathAssignmentId}/submit`)
      .set('Cookie', student5ManualCookie)
      .send({ textResponse: 'Grade 5A student math work' })
      .expect(201);

    await request(app)
      .post(`/api/v1/assignments/${g8MathAssignmentId}/submit`)
      .set('Cookie', student8Cookie)
      .send({ textResponse: 'Grade 8A student math work' })
      .expect(201);

    // 5a. Both co-teachers (mathLead & mathCoTeacher) see Grade 5A and Grade 5A Math course/queue/students
    for (const coTeacherCookie of [mathLeadCookie, mathCoTeacherCookie]) {
      const myClasses = await request(app)
        .get(`/api/v1/tenants/${schoolAId}/classes`)
        .set('Cookie', coTeacherCookie);
      expect(myClasses.status).toBe(200);
      expect(myClasses.body.data.map((c: { id: string }) => c.id)).toEqual([class5AId]);

      const roster5A = await request(app)
        .get(`/api/v1/tenants/${schoolAId}/classes/${class5AId}/students`)
        .set('Cookie', coTeacherCookie);
      expect(roster5A.status).toBe(200);
      const rosterIds = roster5A.body.data.students.map((s: { studentUserId: string }) => s.studentUserId);
      expect(rosterIds).toContain(student5ManualUserId);
      expect(rosterIds).toContain(student5EmailInviteUserId);
      expect(rosterIds).not.toContain(student8UserId);

      const st5Profile = await request(app)
        .get(`/api/v1/tenants/${schoolAId}/students/${student5ManualUserId}`)
        .set('Cookie', coTeacherCookie);
      expect(st5Profile.status).toBe(200);
      expect(st5Profile.body.data.student.id).toBe(student5ManualUserId);

      const overview = await request(app)
        .get('/api/v1/portals/teacher/overview')
        .set('Cookie', coTeacherCookie);
      expect(overview.status).toBe(200);
      const overviewCourseIds = overview.body.data.courses.map((c: { id: string }) => c.id);
      expect(overviewCourseIds).toContain(g5MathCourseId);
      expect(overviewCourseIds).not.toContain(g5ScienceCourseId);
      expect(overviewCourseIds).not.toContain(g8MathCourseId);

      const queueAssignmentIds = overview.body.data.gradingQueue.items.map(
        (i: { assignmentId: string }) => i.assignmentId
      );
      expect(queueAssignmentIds).toContain(g5MathAssignmentId);
      expect(queueAssignmentIds).not.toContain(g8MathAssignmentId);

      const progressUserIds = overview.body.data.studentProgress.items.map(
        (p: { userId: string }) => p.userId
      );
      expect(progressUserIds).toContain(student5ManualUserId);
      expect(progressUserIds).not.toContain(student8UserId);
    }

    // 5b. mathLeadTeacher CANNOT access unassigned class8A, unassigned students, unassigned Science subject course, or Grade 8 assignments (all 403!)
    const blockedClassDetail = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/classes/${class8AId}`)
      .set('Cookie', mathLeadCookie);
    expect(blockedClassDetail.status).toBe(403);

    const blockedClassRoster = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/classes/${class8AId}/students`)
      .set('Cookie', mathLeadCookie);
    expect(blockedClassRoster.status).toBe(403);

    const blockedStudentProfile1 = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/students/${student8UserId}`)
      .set('Cookie', mathLeadCookie);
    expect(blockedStudentProfile1.status).toBe(403);

    const blockedStudentProfile2 = await request(app)
      .get(`/api/v1/portals/teacher/students/${student8UserId}`)
      .set('Cookie', mathLeadCookie);
    expect(blockedStudentProfile2.status).toBe(403);

    const blockedMemberById = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/members/${student8MemberId}`)
      .set('Cookie', mathLeadCookie);
    expect(blockedMemberById.status).toBe(403);

    const scopedMembersList = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/members`)
      .set('Cookie', mathLeadCookie);
    expect(scopedMembersList.status).toBe(200);
    expect(
      scopedMembersList.body.data.some((m: { user: { id: string } }) => m.user.id === student8UserId)
    ).toBe(false);

    const blockedOverviewClassFilter = await request(app)
      .get(`/api/v1/portals/teacher/overview?classId=${class8AId}`)
      .set('Cookie', mathLeadCookie);
    expect(blockedOverviewClassFilter.status).toBe(403);

    // Same class (5A), different unassigned subject (Science) -> 403 Forbidden!
    const blockedOtherSubjectCourse = await request(app)
      .get(`/api/v1/courses/${g5ScienceCourseId}`)
      .set('Cookie', mathLeadCookie);
    expect(blockedOtherSubjectCourse.status).toBe(403);

    // Same subject (Math), different unassigned class (8A) -> 403 Forbidden!
    const blockedOtherClassCourse = await request(app)
      .get(`/api/v1/courses/${g8MathCourseId}`)
      .set('Cookie', mathLeadCookie);
    expect(blockedOtherClassCourse.status).toBe(403);

    const blockedOtherAssignmentSubs = await request(app)
      .get(`/api/v1/assignments/${g8MathAssignmentId}/submissions`)
      .set('Cookie', mathLeadCookie);
    expect(blockedOtherAssignmentSubs.status).toBe(403);

    // Cross-tenant spoofing (School B ID in URL or header) returns 403 Forbidden
    const crossTenantClasses = await request(app)
      .get(`/api/v1/tenants/${schoolBId}/classes`)
      .set('Cookie', mathLeadCookie);
    expect(crossTenantClasses.status).toBe(403);

    const crossTenantHeader = await request(app)
      .get('/api/v1/classes')
      .set('Cookie', adminCookie)
      .set('X-Tenant-Id', schoolBId);
    expect(crossTenantHeader.status).toBe(403);
  });

  it('6. Segregates students by Class (1–10) and Division (A–Z) on creation, directory filtering, and cross-division access', async () => {
    // 6a. Rejects out-of-range Class (0, 11), invalid Division ('AA', '1'), or unpaired Class/Division
    const invalidPayloads = [
      { classNumber: 0, division: 'A' },
      { classNumber: 11, division: 'A' },
      { classNumber: 5, division: 'AA' },
      { classNumber: 5, division: '1' },
      { classNumber: 5 }, // missing division
      { division: 'B' }, // missing classNumber/gradeId
    ];

    for (const invalid of invalidPayloads) {
      const badRes = await request(app)
        .post(`/api/v1/tenants/${schoolAId}/members`)
        .set('Cookie', adminCookie)
        .send({
          email: trackEmail(`invalid.${Math.random().toString(36).slice(2, 8)}.${ts}@oakridge.edu`),
          firstName: 'Invalid',
          lastName: 'Student',
          role: 'STUDENT',
          ...invalid,
        });
      expect(badRes.status).toBe(400);
    }

    // 6b. Creating a Class 5 - Division A student links directly to existing Grade 5 - Section A (class5AId)
    const student5AEmail = trackEmail(`student.c5.diva.${ts}@oakridge.edu`);
    const create5ARes = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/members`)
      .set('Cookie', adminCookie)
      .send({
        email: student5AEmail,
        firstName: 'Ananya',
        lastName: 'DivA',
        password: 'Student5ADiv!',
        role: 'STUDENT',
        classNumber: 5,
        division: 'a', // lowercase normalized to uppercase 'A'
        mustChangePassword: false,
      });
    expect(create5ARes.status).toBe(201);
    expect(create5ARes.body.data.classNumber).toBe(5);
    expect(create5ARes.body.data.division).toBe('A');
    expect(create5ARes.body.data.gradeId).toBe(grade5Id);
    expect(create5ARes.body.data.enrolledClassId).toBe(class5AId);

    // Verify /auth/me returns classNumber and division on activeTenant
    const login5A = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: student5AEmail, password: 'Student5ADiv!' });
    expect(login5A.status).toBe(200);
    const cookie5A = login5A.headers['set-cookie'][0];

    const me5A = await request(app).get('/api/v1/auth/me').set('Cookie', cookie5A);
    expect(me5A.status).toBe(200);
    expect(me5A.body.data.activeTenant.classNumber).toBe(5);
    expect(me5A.body.data.activeTenant.division).toBe('A');

    // 6c. Creating a Class 5 - Division B student auto-provisions/links Division B classroom & segregates from Division A
    const student5BEmail = trackEmail(`student.c5.divb.${ts}@oakridge.edu`);
    const create5BRes = await request(app)
      .post(`/api/v1/tenants/${schoolAId}/members`)
      .set('Cookie', adminCookie)
      .send({
        email: student5BEmail,
        firstName: 'Kabir',
        lastName: 'DivB',
        password: 'Student5BDiv!',
        role: 'STUDENT',
        classNumber: 5,
        division: 'B',
        mustChangePassword: false,
      });
    expect(create5BRes.status).toBe(201);
    expect(create5BRes.body.data.classNumber).toBe(5);
    expect(create5BRes.body.data.division).toBe('B');
    expect(create5BRes.body.data.gradeId).toBe(grade5Id);
    expect(create5BRes.body.data.enrolledClassId).toBeDefined();
    expect(create5BRes.body.data.enrolledClassId).not.toBe(class5AId);

    const student5BUserId = create5BRes.body.data.user.id;
    const student5BMemberId = create5BRes.body.data.id;
    const class5BId = create5BRes.body.data.enrolledClassId;

    const login5B = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: student5BEmail, password: 'Student5BDiv!' });
    expect(login5B.status).toBe(200);
    const cookie5B = login5B.headers['set-cookie'][0];

    // Directory filtering segregates Class 5 Division A vs Class 5 Division B
    const [listDivA, listDivB] = await Promise.all([
      request(app)
        .get(`/api/v1/tenants/${schoolAId}/members?role=STUDENT&classNumber=5&division=A`)
        .set('Cookie', adminCookie),
      request(app)
        .get(`/api/v1/tenants/${schoolAId}/members?role=STUDENT&classNumber=5&division=B`)
        .set('Cookie', adminCookie),
    ]);
    expect(listDivA.status).toBe(200);
    expect(listDivB.status).toBe(200);

    const divAEmails = listDivA.body.data.map((m: { user: { email: string } }) => m.user.email);
    const divBEmails = listDivB.body.data.map((m: { user: { email: string } }) => m.user.email);
    expect(divAEmails).toContain(student5AEmail);
    expect(divAEmails).not.toContain(student5BEmail);
    expect(divBEmails).toEqual([student5BEmail]);

    // 6d. Cross-division isolation: Class 5 Division B student gets 403 on Class 5 Division A classroom, course, and assignment
    const [divBToClass5A, divBToCourse5A, divBToAssignment5A, teacher5AToStudent5B] =
      await Promise.all([
        request(app)
          .get(`/api/v1/tenants/${schoolAId}/classes/${class5AId}`)
          .set('Cookie', cookie5B),
        request(app).get(`/api/v1/courses/${g5MathCourseId}`).set('Cookie', cookie5B),
        request(app).get(`/api/v1/assignments/${g5MathAssignmentId}`).set('Cookie', cookie5B),
        request(app)
          .get(`/api/v1/tenants/${schoolAId}/students/${student5BUserId}`)
          .set('Cookie', mathLeadCookie),
      ]);
    expect(divBToClass5A.status).toBe(403);
    expect(divBToCourse5A.status).toBe(403);
    expect(divBToAssignment5A.status).toBe(403);
    expect(teacher5AToStudent5B.status).toBe(403);

    // Meanwhile Class 5 Division B student CAN access their own Division B classroom
    const ownClass5B = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/classes/${class5BId}`)
      .set('Cookie', cookie5B);
    expect(ownClass5B.status).toBe(200);
    expect(ownClass5B.body.data.section).toBe('B');

    // 6e. Updating student Class/Division via PATCH moves them cleanly to the new Class & Division
    const moveRes = await request(app)
      .patch(`/api/v1/tenants/${schoolAId}/members/${student5BMemberId}`)
      .set('Cookie', adminCookie)
      .send({ classNumber: 10, division: 'Z' });
    expect(moveRes.status).toBe(200);
    expect(moveRes.body.data.member.classNumber).toBe(10);
    expect(moveRes.body.data.member.division).toBe('Z');

    // Previous Class 5 Division B classroom is now 403 for the moved Class 10 Division Z student
    const oldClassAfterMove = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/classes/${class5BId}`)
      .set('Cookie', cookie5B);
    expect(oldClassAfterMove.status).toBe(403);
  });

  it('7. Tenant Admin creates classroom courses, assigns teachers & students via Class (1–10) + Division (A–Z) bulk selection, and enforces strict scoped Courses visibility (403 on unassigned)', async () => {
    // 7a. Create Grade 7 + Division C (2 students) and Division D (1 student)
    const meAdminRes = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/grades`)
      .set('Cookie', adminCookie);
    expect(meAdminRes.status).toBe(200);
    const grade7 = meAdminRes.body.data.find((g: { code: string }) => g.code === 'G7');
    expect(grade7).toBeDefined();

    const s7C1Email = trackEmail(`c7.divc.1.${ts}@oakridge.edu`);
    const s7C2Email = trackEmail(`c7.divc.2.${ts}@oakridge.edu`);
    const s7D1Email = trackEmail(`c7.divd.1.${ts}@oakridge.edu`);

    const [s7C1Res, s7C2Res, s7D1Res] = await Promise.all([
      request(app).post(`/api/v1/tenants/${schoolAId}/members`).set('Cookie', adminCookie).send({
        email: s7C1Email,
        firstName: 'Siddharth',
        lastName: 'C1',
        password: 'Student7Pass!',
        role: 'STUDENT',
        classNumber: 7,
        division: 'C',
        mustChangePassword: false,
      }),
      request(app).post(`/api/v1/tenants/${schoolAId}/members`).set('Cookie', adminCookie).send({
        email: s7C2Email,
        firstName: 'Tara',
        lastName: 'C2',
        password: 'Student7Pass!',
        role: 'STUDENT',
        classNumber: 7,
        division: 'C',
        mustChangePassword: false,
      }),
      request(app).post(`/api/v1/tenants/${schoolAId}/members`).set('Cookie', adminCookie).send({
        email: s7D1Email,
        firstName: 'Vikram',
        lastName: 'D1',
        password: 'Student7Pass!',
        role: 'STUDENT',
        classNumber: 7,
        division: 'D',
        mustChangePassword: false,
      }),
    ]);
    expect(s7C1Res.status).toBe(201);
    expect(s7C2Res.status).toBe(201);
    expect(s7D1Res.status).toBe(201);

    const s7C1Id = s7C1Res.body.data.user.id;
    const s7C2Id = s7C2Res.body.data.user.id;
    const s7D1Id = s7D1Res.body.data.user.id;
    const class7CId = s7C1Res.body.data.enrolledClassId;
    expect(class7CId).toBeDefined();
    expect(s7C2Res.body.data.enrolledClassId).toBe(class7CId);

    const loginCookie = async (email: string, password: string) => {
      const r = await request(app).post('/api/v1/auth/login').send({ email, password });
      expect(r.status).toBe(200);
      return r.headers['set-cookie'][0] as string;
    };

    const [s7C1Cookie, s7C2Cookie, s7D1Cookie] = await Promise.all([
      loginCookie(s7C1Email, 'Student7Pass!'),
      loginCookie(s7C2Email, 'Student7Pass!'),
      loginCookie(s7D1Email, 'Student7Pass!'),
    ]);

    // 7b. TENANT_ADMIN creates 2 courses inside Classroom 7-C WITHOUT auto-enrolling class students
    const [course1Res, course2Res] = await Promise.all([
      request(app)
        .post('/api/v1/courses')
        .set('Cookie', adminCookie)
        .send({
          title: `Class 7-C Math Stream ${ts}`,
          slug: `c7c-math-${ts}`,
          summary: 'Grade 7 Div C Mathematics',
          gradeId: grade7.id,
          classId: class7CId,
          subjectId: mathSubjectId,
          status: 'PUBLISHED',
          teacherUserIds: [mathLeadUserId],
          enrollClassStudents: false,
        }),
      request(app)
        .post('/api/v1/courses')
        .set('Cookie', adminCookie)
        .send({
          title: `Class 7-C Science Elective ${ts}`,
          slug: `c7c-sci-${ts}`,
          summary: 'Grade 7 Div C Science Elective',
          gradeId: grade7.id,
          classId: class7CId,
          subjectId: scienceSubjectId,
          status: 'PUBLISHED',
          enrollClassStudents: false,
        }),
    ]);
    expect(course1Res.status).toBe(201);
    expect(course2Res.status).toBe(201);
    const course1Id = course1Res.body.data.id;
    const course2Id = course2Res.body.data.id;

    // Assign Science teacher specifically to Course 2 via PUT /courses/:courseId/teachers
    const assignC2Teacher = await request(app)
      .put(`/api/v1/courses/${course2Id}/teachers`)
      .set('Cookie', adminCookie)
      .send({ teacherUserIds: [scienceTeacherUserId] });
    expect(assignC2Teacher.status).toBe(200);
    expect(assignC2Teacher.body.data.teachers).toHaveLength(1);
    expect(assignC2Teacher.body.data.teachers[0].id).toBe(scienceTeacherUserId);

    // 7c. Filter students by Class 7 + Division C (returns strictly the 2 Division C students, excluding Division D)
    const filtered7C = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/members?role=STUDENT&classNumber=7&division=C`)
      .set('Cookie', adminCookie);
    expect(filtered7C.status).toBe(200);
    const filtered7CIds = filtered7C.body.data.map((m: { user: { id: string } }) => m.user.id);
    expect(filtered7CIds).toEqual(expect.arrayContaining([s7C1Id, s7C2Id]));
    expect(filtered7CIds).not.toContain(s7D1Id);

    // 7d. Bulk enroll ("Select All" of Class 7 + Division C) into Course 1, and only Student #1 into Course 2
    const bulkC1 = await request(app)
      .post(`/api/v1/courses/${course1Id}/enrollments/bulk`)
      .set('Cookie', adminCookie)
      .send({
        selectAllFiltered: true,
        classNumber: 7,
        division: 'C',
      });
    expect(bulkC1.status).toBe(201);
    expect(bulkC1.body.data.enrolledCount).toBe(2);
    expect(bulkC1.body.data.studentUserIds).toEqual(expect.arrayContaining([s7C1Id, s7C2Id]));
    expect(bulkC1.body.data.studentUserIds).not.toContain(s7D1Id);

    // Explicitly enroll only s7C1Id into Course 2
    const bulkC2 = await request(app)
      .post(`/api/v1/courses/${course2Id}/enrollments/bulk`)
      .set('Cookie', adminCookie)
      .send({ studentUserIds: [s7C1Id] });
    expect(bulkC2.status).toBe(201);
    expect(bulkC2.body.data.enrolledCount).toBe(1);

    // 7e. Strict Scoped Courses Visibility for Students & Teachers
    const [c1ListS1, c1ListS2, c1ListSD, cListMathLead, cListGrade8Teacher] = await Promise.all([
      request(app).get(`/api/v1/tenants/${schoolAId}/courses`).set('Cookie', s7C1Cookie),
      request(app).get(`/api/v1/tenants/${schoolAId}/courses`).set('Cookie', s7C2Cookie),
      request(app).get(`/api/v1/tenants/${schoolAId}/courses`).set('Cookie', s7D1Cookie),
      request(app).get(`/api/v1/tenants/${schoolAId}/courses`).set('Cookie', mathLeadCookie),
      request(app).get(`/api/v1/tenants/${schoolAId}/courses`).set('Cookie', grade8TeacherCookie),
    ]);

    const idsOf = (res: request.Response) =>
      (res.body.data as Array<{ id: string }>).map((c) => c.id);

    // Student 7C-1 sees both Course 1 and Course 2
    expect(idsOf(c1ListS1)).toContain(course1Id);
    expect(idsOf(c1ListS1)).toContain(course2Id);

    // Student 7C-2 sees Course 1 ONLY, NOT Course 2 (even though in same Class 7-C!)
    expect(idsOf(c1ListS2)).toContain(course1Id);
    expect(idsOf(c1ListS2)).not.toContain(course2Id);

    // Student 7D-1 (different division, same Grade 7) sees NEITHER Course 1 nor Course 2
    expect(idsOf(c1ListSD)).not.toContain(course1Id);
    expect(idsOf(c1ListSD)).not.toContain(course2Id);

    // Also verify GET /api/v1/courses matches the same strict scoping
    const s2DirectList = await request(app).get('/api/v1/courses').set('Cookie', s7C2Cookie);
    expect(s2DirectList.status).toBe(200);
    expect(idsOf(s2DirectList)).not.toContain(course2Id);

    // Direct GET /api/v1/courses/:courseId returns 403 Forbidden for unassigned students
    const [s2BlockedC2, sDBlockedC1, sDBlockedC2] = await Promise.all([
      request(app).get(`/api/v1/courses/${course2Id}`).set('Cookie', s7C2Cookie),
      request(app).get(`/api/v1/courses/${course1Id}`).set('Cookie', s7D1Cookie),
      request(app).get(`/api/v1/courses/${course2Id}`).set('Cookie', s7D1Cookie),
    ]);
    expect(s2BlockedC2.status).toBe(403);
    expect(sDBlockedC1.status).toBe(403);
    expect(sDBlockedC2.status).toBe(403);

    // Assigned teacher (mathLead) sees Course 1, NOT Course 2; unassigned grade8Teacher gets 403 on both
    expect(idsOf(cListMathLead)).toContain(course1Id);
    expect(idsOf(cListMathLead)).not.toContain(course2Id);
    expect(idsOf(cListGrade8Teacher)).not.toContain(course1Id);
    expect(idsOf(cListGrade8Teacher)).not.toContain(course2Id);

    const [mathLeadC1, mathLeadBlockedC2, mathLeadC1Students, mathLeadBlockedC2Students, g8BlockedC1] =
      await Promise.all([
        request(app).get(`/api/v1/courses/${course1Id}`).set('Cookie', mathLeadCookie),
        request(app).get(`/api/v1/courses/${course2Id}`).set('Cookie', mathLeadCookie),
        request(app).get(`/api/v1/courses/${course1Id}/students`).set('Cookie', mathLeadCookie),
        request(app).get(`/api/v1/courses/${course2Id}/students`).set('Cookie', mathLeadCookie),
        request(app).get(`/api/v1/courses/${course1Id}`).set('Cookie', grade8TeacherCookie),
      ]);
    expect(mathLeadC1.status).toBe(200);
    expect(mathLeadBlockedC2.status).toBe(403);
    expect(mathLeadC1Students.status).toBe(200);
    expect(mathLeadC1Students.body.data.students).toHaveLength(2);
    expect(mathLeadBlockedC2Students.status).toBe(403);
    expect(g8BlockedC1.status).toBe(403);

    // Removing s7C1Id from Course 1 immediately removes visibility and blocks direct access (403)
    const removeRes = await request(app)
      .delete(`/api/v1/courses/${course1Id}/enrollments/${s7C1Id}`)
      .set('Cookie', adminCookie);
    expect(removeRes.status).toBe(200);

    const afterRemoveList = await request(app)
      .get(`/api/v1/tenants/${schoolAId}/courses`)
      .set('Cookie', s7C1Cookie);
    expect(afterRemoveList.status).toBe(200);
    expect(idsOf(afterRemoveList)).not.toContain(course1Id);

    const afterRemoveDirect = await request(app)
      .get(`/api/v1/courses/${course1Id}`)
      .set('Cookie', s7C1Cookie);
    expect(afterRemoveDirect.status).toBe(403);

    // Cross-tenant spoofed header on bulk enrollment rejected with 403
    const crossSpoof = await request(app)
      .post(`/api/v1/courses/${course1Id}/enrollments/bulk`)
      .set('Cookie', adminCookie)
      .set('X-Tenant-Id', schoolBId)
      .send({ studentUserIds: [s7C1Id] });
    expect(crossSpoof.status).toBe(403);
  });
});
