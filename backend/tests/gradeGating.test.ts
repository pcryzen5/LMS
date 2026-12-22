import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/utils/prisma.js';
import { createEphemeralSchoolFixture, EphemeralSchoolFixture } from './fixtures/ephemeralSchool.js';

const app = createApp();

describe('Phase 2: School-Scoped Grade Gating & Admin Student Creation', () => {
  let fixture: EphemeralSchoolFixture;
  let adminCookie: string;
  let teacherCookie: string;
  let student5Cookie: string;
  let student6Cookie: string;
  let otherTenantCookie: string;

  let qmsTenantId: string;
  let grade5Id: string;
  let grade6Id: string;
  let class5CourseId: string;
  let class6CourseId: string;
  let universalCourseId: string;
  let otherTenantId: string;
  let otherUserEmail: string;

  beforeAll(async () => {
    fixture = await createEphemeralSchoolFixture(app);
    adminCookie = fixture.adminCookie;
    teacherCookie = fixture.teacherCookie;
    student5Cookie = fixture.student5Cookie;
    student6Cookie = fixture.student6Cookie;
    qmsTenantId = fixture.tenantId;
    grade5Id = fixture.grade5Id;
    grade6Id = fixture.grade6Id;
    class5CourseId = fixture.class5CourseId;
    class6CourseId = fixture.class6CourseId;
    universalCourseId = fixture.universalCourseId;

    const platformAdminCookie = fixture.platformAdminCookie;

    const createTenantRes = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformAdminCookie)
      .send({ name: 'Other School', slug: `other-school-${Date.now()}` });
    expect(createTenantRes.status).toBe(201);
    otherTenantId = createTenantRes.body.data.tenant.id;

    otherUserEmail = `other.owner.${Date.now()}@example.com`;
    const createMemberRes = await request(app)
      .post(`/api/v1/tenants/${otherTenantId}/members`)
      .set('Cookie', platformAdminCookie)
      .send({
        email: otherUserEmail,
        password: 'OtherPassword123!',
        firstName: 'Outside',
        lastName: 'Owner',
        role: 'TENANT_ADMIN',
        mustChangePassword: false,
      });
    expect(createMemberRes.status).toBe(201);

    const otherLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: otherUserEmail, password: 'OtherPassword123!' });
    expect(otherLoginRes.status).toBe(200);
    otherTenantCookie = otherLoginRes.headers['set-cookie'][0];
  });

  afterAll(async () => {
    if (otherTenantId) {
      await prisma.tenant.delete({ where: { id: otherTenantId } }).catch(() => null);
    }
    if (otherUserEmail) {
      await prisma.user.deleteMany({ where: { email: otherUserEmail } }).catch(() => null);
    }
    if (fixture) {
      await fixture.cleanup();
    }
  });

  describe('School Admin Direct Student Creation & Management', () => {
    it('allows school admin to create a student with gradeId and mustChangePassword', async () => {
      const newStudentEmail = `new.student.${Date.now()}@queenmary.edu`;
      const res = await request(app)
        .post(`/api/v1/tenants/${qmsTenantId}/members`)
        .set('Cookie', adminCookie)
        .send({
          email: newStudentEmail,
          firstName: 'Oliver',
          lastName: 'Twist',
          role: 'STUDENT',
          gradeId: grade5Id,
          password: 'TempPassword123!',
          mustChangePassword: true,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.role).toBe('STUDENT');
      expect(res.body.data.gradeId).toBe(grade5Id);
      expect(res.body.data.user.email).toBe(newStudentEmail);
      expect(res.body.data.user.mustChangePassword).toBe(true);

      // Verify immediate login with temporary password
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: newStudentEmail, password: 'TempPassword123!' });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.user.mustChangePassword).toBe(true);
    });

    it('rejects student creation if gradeId belongs to another school/tenant', async () => {
      // Create a grade in otherTenant
      const otherGrade = await prisma.gradeLevel.create({
        data: {
          tenantId: otherTenantId,
          name: 'Grade X',
        },
      });

      const res = await request(app)
        .post(`/api/v1/tenants/${qmsTenantId}/members`)
        .set('Cookie', adminCookie)
        .send({
          email: `invalid.grade.${Date.now()}@queenmary.edu`,
          firstName: 'Invalid',
          lastName: 'Student',
          role: 'STUDENT',
          gradeId: otherGrade.id,
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toContain('grade was not found');
    });

    it('prevents a student from creating members (403 Forbidden)', async () => {
      const res = await request(app)
        .post(`/api/v1/tenants/${qmsTenantId}/members`)
        .set('Cookie', student5Cookie)
        .send({
          email: `unauthorized.${Date.now()}@queenmary.edu`,
          firstName: 'Hacker',
          lastName: 'Student',
          role: 'STUDENT',
        });

      expect(res.status).toBe(403);
    });

    it('prevents an admin from other tenant from creating members in Queen Mary School (403 Forbidden)', async () => {
      const res = await request(app)
        .post(`/api/v1/tenants/${qmsTenantId}/members`)
        .set('Cookie', otherTenantCookie)
        .send({
          email: `cross.tenant.${Date.now()}@queenmary.edu`,
          firstName: 'Cross',
          lastName: 'Tenant',
          role: 'STUDENT',
        });

      expect(res.status).toBe(403);
    });
  });

  describe('Grade Level Management Endpoints', () => {
    it('allows school admin to list grades', async () => {
      const res = await request(app)
        .get(`/api/v1/tenants/${qmsTenantId}/grades`)
        .set('Cookie', adminCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      const gradeNames = res.body.data.map((g: any) => g.name);
      expect(gradeNames).toContain('Class 5');
      expect(gradeNames).toContain('Class 6');
    });

    it('allows school admin to create a new grade level', async () => {
      const res = await request(app)
        .post(`/api/v1/tenants/${qmsTenantId}/grades`)
        .set('Cookie', adminCookie)
        .send({
          name: `Class 7 - ${Date.now()}`,
          code: 'CLS-07',
          description: 'Junior Middle School',
          orderIndex: 7,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.code).toBe('CLS-07');
    });
  });

  describe('Grade-Gated Course & Study Materials Access Control', () => {
    it('Class 5 student can ONLY see Class 5 courses and Universal courses', async () => {
      const res = await request(app)
        .get('/api/v1/courses')
        .set('Cookie', student5Cookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const visibleIds = res.body.data.map((c: any) => c.id);
      expect(visibleIds).toContain(class5CourseId);
      expect(visibleIds).toContain(universalCourseId);
      expect(visibleIds).not.toContain(class6CourseId);
    });

    it('Class 6 student can ONLY see Class 6 courses and Universal courses', async () => {
      const res = await request(app)
        .get('/api/v1/courses')
        .set('Cookie', student6Cookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const visibleIds = res.body.data.map((c: any) => c.id);
      expect(visibleIds).toContain(class6CourseId);
      expect(visibleIds).toContain(universalCourseId);
      expect(visibleIds).not.toContain(class5CourseId);
    });

    it('Class 5 student gets 403 Forbidden when directly requesting Class 6 course', async () => {
      const res = await request(app)
        .get(`/api/v1/courses/${class6CourseId}`)
        .set('Cookie', student5Cookie);

      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('not available for your grade level');
    });

    it('Class 6 student gets 403 Forbidden when directly requesting Class 5 course', async () => {
      const res = await request(app)
        .get(`/api/v1/courses/${class5CourseId}`)
        .set('Cookie', student6Cookie);

      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('not available for your grade level');
    });

    it('Class 5 student CAN access Class 5 course details', async () => {
      const res = await request(app)
        .get(`/api/v1/courses/${class5CourseId}`)
        .set('Cookie', student5Cookie);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(class5CourseId);
      expect(res.body.data.grade.name).toBe('Class 5');
    });

    it('Teacher can see all courses regardless of grade', async () => {
      const res = await request(app)
        .get('/api/v1/courses')
        .set('Cookie', teacherCookie);

      expect(res.status).toBe(200);
      const visibleIds = res.body.data.map((c: any) => c.id);
      expect(visibleIds).toContain(class5CourseId);
      expect(visibleIds).toContain(class6CourseId);
      expect(visibleIds).toContain(universalCourseId);
    });

    it('Cross-tenant user cannot access Queen Mary School courses (404 Not Found to prevent leaking existence)', async () => {
      const res = await request(app)
        .get(`/api/v1/courses/${class5CourseId}`)
        .set('Cookie', otherTenantCookie);

      expect(res.status).toBe(404);
      expect(res.body.error.message).toContain('not found in this organization');
    });
  });

  describe('Platform Admin-Only Organization Creation', () => {
    it('denies organization creation for School Admin (TENANT_ADMIN) with 403 Forbidden', async () => {
      const res = await request(app)
        .post('/api/v1/tenants')
        .set('Cookie', adminCookie)
        .send({ name: 'School Admin Attempt', slug: `qms-admin-attempt-${Date.now()}` });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('denies organization creation for Teacher with 403 Forbidden', async () => {
      const res = await request(app)
        .post('/api/v1/tenants')
        .set('Cookie', teacherCookie)
        .send({ name: 'Teacher Attempt', slug: `qms-teacher-attempt-${Date.now()}` });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('denies organization creation for Student with 403 Forbidden', async () => {
      const res = await request(app)
        .post('/api/v1/tenants')
        .set('Cookie', student5Cookie)
        .send({ name: 'Student Attempt', slug: `qms-student-attempt-${Date.now()}` });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('allows seeded Platform Admin to create an organization (201 Created)', async () => {
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'admin@gmail.com', password: 'Admin1234!' });
      expect(loginRes.status).toBe(200);
      const platformAdminCookie = loginRes.headers['set-cookie'][0];

      const res = await request(app)
        .post('/api/v1/tenants')
        .set('Cookie', platformAdminCookie)
        .send({ name: 'Platform Approved School', slug: `platform-approved-${Date.now()}` });

      let createdTenantId: string | undefined;
      try {
        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        createdTenantId = res.body.data.tenant.id;
        expect(createdTenantId).toBeDefined();
      } finally {
        if (createdTenantId) {
          await prisma.tenant.delete({ where: { id: createdTenantId } }).catch(() => null);
        }
      }
    });
  });
});
