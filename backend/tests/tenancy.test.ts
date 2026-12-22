import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { getEmailProvider, setEmailProvider, TestEmailAdapter } from '../src/integrations/email/index.js';
import { prisma } from '../src/utils/prisma.js';

const app = createApp();

describe('Multi-Tenant Isolation & Role-Based Access Control', () => {
  const platformAdmin = {
    email: `platform.admin.${Date.now()}@example.com`,
    password: 'Password123!',
    firstName: 'Platform',
    lastName: 'Admin',
  };

  const userA = {
    email: `owner.tenantA.${Date.now()}@example.com`,
    password: 'Password123!',
    firstName: 'Alice',
    lastName: 'Owner',
  };

  const userB = {
    email: `owner.tenantB.${Date.now()}@example.com`,
    password: 'Password123!',
    firstName: 'Bob',
    lastName: 'Owner',
  };

  const userC = {
    email: `student.tenantA.${Date.now()}@example.com`,
    password: 'Password123!',
    firstName: 'Charlie',
    lastName: 'Student',
  };

  let platformAdminCookie: string;
  let cookieA: string;
  let cookieB: string;
  let cookieC: string;

  let tenantAId: string;
  let tenantBId: string;

  beforeAll(async () => {
    setEmailProvider(new TestEmailAdapter());

    // 0. Register Platform Admin test user and promote exclusively to isPlatformAdmin: true
    const resPlatformAdmin = await request(app).post('/api/v1/auth/register').send(platformAdmin);
    expect(resPlatformAdmin.status).toBe(201);
    await prisma.user.update({
      where: { email: platformAdmin.email.toLowerCase() },
      data: { isPlatformAdmin: true },
    });
    platformAdminCookie = resPlatformAdmin.headers['set-cookie'][0];

    // 1. Register User A (regular user, isPlatformAdmin: false)
    const resA = await request(app).post('/api/v1/auth/register').send(userA);
    expect(resA.status).toBe(201);
    cookieA = resA.headers['set-cookie'][0];

    // 2. Register User B (regular user, isPlatformAdmin: false)
    const resB = await request(app).post('/api/v1/auth/register').send(userB);
    expect(resB.status).toBe(201);
    cookieB = resB.headers['set-cookie'][0];

    // 3. Register User C (regular user, isPlatformAdmin: false)
    const resC = await request(app).post('/api/v1/auth/register').send(userC);
    expect(resC.status).toBe(201);
    cookieC = resC.headers['set-cookie'][0];
  });

  afterAll(async () => {
    // Clean up created test data
    if (tenantAId) {
      await prisma.tenant.delete({ where: { id: tenantAId } }).catch(() => null);
    }
    if (tenantBId) {
      await prisma.tenant.delete({ where: { id: tenantBId } }).catch(() => null);
    }
    await prisma.user.deleteMany({
      where: {
        email: { in: [platformAdmin.email, userA.email, userB.email, userC.email] },
      },
    }).catch(() => null);
  });

  it('Unauthenticated user CANNOT create an organization (401 Unauthorized)', async () => {
    const res = await request(app)
      .post('/api/v1/tenants')
      .send({
        name: 'Unauth Academy',
        slug: `unauth-academy-${Date.now()}`,
      });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('Non-admin registered user (User A) CANNOT create an organization (403 Forbidden)', async () => {
    const res = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', cookieA)
      .send({
        name: 'Unauthorized Academy',
        slug: `unauth-user-academy-${Date.now()}`,
      });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('Platform Admin creates Tenant A and assigns User A as TENANT_ADMIN', async () => {
    const slugA = `alpha-academy-${Date.now()}`;
    const res = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformAdminCookie)
      .send({
        name: 'Alpha Academy',
        slug: slugA,
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.tenant.name).toBe('Alpha Academy');
    expect(res.body.data.role).toBe('TENANT_OWNER');
    tenantAId = res.body.data.tenant.id;

    const addMemberRes = await request(app)
      .post(`/api/v1/tenants/${tenantAId}/members`)
      .set('Cookie', platformAdminCookie)
      .send({
        email: userA.email,
        firstName: userA.firstName,
        lastName: userA.lastName,
        role: 'TENANT_ADMIN',
      });
    expect(addMemberRes.status).toBe(201);

    const switchRes = await request(app)
      .post('/api/v1/auth/switch-tenant')
      .set('Cookie', cookieA)
      .send({ tenantId: tenantAId });
    expect(switchRes.status).toBe(200);
  });

  it('ROLE ENFORCEMENT: TENANT_ADMIN (User A) CANNOT create an organization (403 Forbidden)', async () => {
    const res = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', cookieA)
      .send({
        name: 'Tenant Admin Side Academy',
        slug: `tenant-admin-side-${Date.now()}`,
      });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('Platform Admin creates Tenant B and assigns User B as TENANT_ADMIN', async () => {
    const slugB = `beta-academy-${Date.now()}`;
    const res = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformAdminCookie)
      .send({
        name: 'Beta Academy',
        slug: slugB,
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.tenant.name).toBe('Beta Academy');
    expect(res.body.data.role).toBe('TENANT_OWNER');
    tenantBId = res.body.data.tenant.id;

    const addMemberRes = await request(app)
      .post(`/api/v1/tenants/${tenantBId}/members`)
      .set('Cookie', platformAdminCookie)
      .send({
        email: userB.email,
        firstName: userB.firstName,
        lastName: userB.lastName,
        role: 'TENANT_ADMIN',
      });
    expect(addMemberRes.status).toBe(201);

    const switchRes = await request(app)
      .post('/api/v1/auth/switch-tenant')
      .set('Cookie', cookieB)
      .send({ tenantId: tenantBId });
    expect(switchRes.status).toBe(200);
  });

  it('TENANT ISOLATION: User B CANNOT view Tenant A details (403 Forbidden)', async () => {
    const res = await request(app)
      .get(`/api/v1/tenants/${tenantAId}`)
      .set('Cookie', cookieB);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('TENANT ISOLATION: User B CANNOT modify Tenant A settings (403 Forbidden)', async () => {
    const res = await request(app)
      .patch(`/api/v1/tenants/${tenantAId}/settings`)
      .set('Cookie', cookieB)
      .send({
        primaryColor: '#ff0000',
      });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('TENANT ISOLATION: User B CANNOT list members of Tenant A (403 Forbidden)', async () => {
    const res = await request(app)
      .get(`/api/v1/tenants/${tenantAId}/members`)
      .set('Cookie', cookieB);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('User A can successfully update Tenant A settings', async () => {
    const res = await request(app)
      .patch(`/api/v1/tenants/${tenantAId}/settings`)
      .set('Cookie', cookieA)
      .send({
        primaryColor: '#10b981',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.tenant.settings.primaryColor).toBe('#10b981');
  });

  it('User A invites User C to Tenant A with STUDENT role', async () => {
    const res = await request(app)
      .post(`/api/v1/tenants/${tenantAId}/invitations`)
      .set('Cookie', cookieA)
      .send({
        email: userC.email,
        role: 'STUDENT',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.role).toBe('STUDENT');

    // Extract token from email adapter
    const emailProvider = getEmailProvider() as TestEmailAdapter;
    const sentEmail = emailProvider.getLastEmail();
    expect(sentEmail).toBeDefined();
    expect(sentEmail?.to).toBe(userC.email.toLowerCase());

    const match = sentEmail?.text.match(/token=([a-f0-9]+)/);
    expect(match).not.toBeNull();
    const inviteToken = match![1];

    // User C accepts the invitation
    const acceptRes = await request(app)
      .post('/api/v1/tenants/invitations/accept')
      .set('Cookie', cookieC)
      .send({ token: inviteToken });

    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.success).toBe(true);
    expect(acceptRes.body.data.role).toBe('STUDENT');
  });

  it('ROLE ENFORCEMENT: User C (STUDENT) CANNOT update Tenant A settings (403 Forbidden)', async () => {
    const res = await request(app)
      .patch(`/api/v1/tenants/${tenantAId}/settings`)
      .set('Cookie', cookieC)
      .send({
        primaryColor: '#000000',
      });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toContain('TENANT_ADMIN');
  });

  it('ROLE ENFORCEMENT: User C (STUDENT) CANNOT invite others to Tenant A (403 Forbidden)', async () => {
    const res = await request(app)
      .post(`/api/v1/tenants/${tenantAId}/invitations`)
      .set('Cookie', cookieC)
      .send({
        email: 'another.person@example.com',
        role: 'STUDENT',
      });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('User C CAN view Tenant A member list as an authorized member', async () => {
    const res = await request(app)
      .get(`/api/v1/tenants/${tenantAId}/members`)
      .set('Cookie', cookieC);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.length).toBeGreaterThanOrEqual(2);
  });
});
