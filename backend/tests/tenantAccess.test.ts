// Integration test for tenant mismatch handling (requireTenantFromSession)
import request from 'supertest';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/utils/prisma.js';

const app = createApp();

describe('Tenant access validation', () => {
  let studentCookie: string;
  let studentTenantId: string;
  let otherTenantId: string;
  let studentEmail: string;

  beforeAll(async () => {
    const platformAdminRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@gmail.com', password: 'Admin1234!' });
    expect(platformAdminRes.status).toBe(200);
    const platformAdminCookie = platformAdminRes.headers['set-cookie'][0];

    const ts = Date.now();
    const schoolRes = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformAdminCookie)
      .send({ name: 'Tenant Access School', slug: `ta-school-${ts}` });
    expect(schoolRes.status).toBe(201);
    studentTenantId = schoolRes.body.data.tenant.id;

    studentEmail = `ta.student.${ts}@example.com`;
    const memberRes = await request(app)
      .post(`/api/v1/tenants/${studentTenantId}/members`)
      .set('Cookie', platformAdminCookie)
      .send({
        email: studentEmail,
        password: 'Student1234!',
        firstName: 'Access',
        lastName: 'Student',
        role: 'STUDENT',
        mustChangePassword: false,
      });
    expect(memberRes.status).toBe(201);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: studentEmail, password: 'Student1234!' });
    expect(loginRes.status).toBe(200);
    studentCookie = loginRes.headers['set-cookie'][0];

    const createRes = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformAdminCookie)
      .send({ name: 'Other School', slug: `other-school-${ts}` });
    expect(createRes.status).toBe(201);
    otherTenantId = createRes.body.data.tenant.id;
  });

  afterAll(async () => {
    if (otherTenantId) {
      await prisma.tenant.delete({ where: { id: otherTenantId } }).catch(() => null);
    }
    if (studentTenantId) {
      await prisma.tenant.delete({ where: { id: studentTenantId } }).catch(() => null);
    }
    if (studentEmail) {
      await prisma.user.deleteMany({ where: { email: studentEmail } }).catch(() => null);
    }
  });

  it('returns 403 when URL tenantId does not match session tenant', async () => {
    // Attempt to list courses using a wrong tenantId (otherTenantId) while authenticated as student of studentTenantId
    const res = await request(app)
      .get(`/api/v1/tenants/${otherTenantId}/members`)
      .set('Cookie', studentCookie);
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toContain('You do not have access to this organization');
  });
});
