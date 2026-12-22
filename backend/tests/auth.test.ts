import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { getEmailProvider, setEmailProvider, TestEmailAdapter } from '../src/integrations/email/index.js';
import { prisma } from '../src/utils/prisma.js';

const app = createApp();

describe('Authentication & Session Management', () => {
  const testUser = {
    email: `test.user.${Date.now()}@example.com`,
    password: 'SecurePassword123!',
    firstName: 'Ada',
    lastName: 'Lovelace',
  };

  let sessionCookie: string;
  let verificationToken: string;

  beforeAll(async () => {
    setEmailProvider(new TestEmailAdapter());
    // Ensure clean state for test email
    await prisma.user.deleteMany({ where: { email: testUser.email } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: testUser.email } });
  });

  it('POST /api/v1/auth/register should create a user, session, and email verification token', async () => {
    const res = await request(app).post('/api/v1/auth/register').send(testUser);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(testUser.email.toLowerCase());
    expect(res.body.data.user.isEmailVerified).toBe(false);

    // Verify session cookie is set
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const cookieStr = Array.isArray(cookies) ? cookies.join(';') : cookies;
    expect(cookieStr).toContain('lp_sid=');
    expect(cookieStr).toContain('HttpOnly');
    sessionCookie = cookieStr;

    // Verify email was sent through email provider adapter
    const emailProvider = getEmailProvider() as TestEmailAdapter;
    const sentEmail = emailProvider.getLastEmail();
    expect(sentEmail).toBeDefined();
    expect(sentEmail?.to).toBe(testUser.email.toLowerCase());
    expect(sentEmail?.subject).toContain('Verify your email');

    // Extract verification token from email
    const match = sentEmail?.text.match(/token=([a-f0-9]+)/);
    expect(match).not.toBeNull();
    verificationToken = match![1];
  });

  it('POST /api/v1/auth/register with duplicate email should be rejected with 409 CONFLICT', async () => {
    const res = await request(app).post('/api/v1/auth/register').send(testUser);

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('POST /api/v1/auth/verify-email with valid token should verify email', async () => {
    const res = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: verificationToken });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const user = await prisma.user.findUnique({ where: { email: testUser.email } });
    expect(user?.isEmailVerified).toBe(true);
  });

  it('POST /api/v1/auth/verify-email reusing the token should fail', async () => {
    const res = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: verificationToken });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('GET /api/v1/auth/me should return current user info with session cookie', async () => {
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', sessionCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(testUser.email.toLowerCase());
    expect(res.body.data.user.isEmailVerified).toBe(true);
  });

  it('GET /api/v1/auth/me without session cookie should return 401 UNAUTHENTICATED', async () => {
    const res = await request(app).get('/api/v1/auth/me');

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('POST /api/v1/auth/login with valid credentials should establish new session', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email: testUser.email,
      password: testUser.password,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(testUser.email.toLowerCase());

    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const cookieStr = Array.isArray(cookies) ? cookies.join(';') : cookies;
    sessionCookie = cookieStr;
  });

  it('POST /api/v1/auth/login with invalid password should fail', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email: testUser.email,
      password: 'WrongPassword999!',
    });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('POST /api/v1/auth/forgot-password should generate reset token and email', async () => {
    const res = await request(app).post('/api/v1/auth/forgot-password').send({
      email: testUser.email,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const emailProvider = getEmailProvider() as TestEmailAdapter;
    const sentEmail = emailProvider.getLastEmail();
    expect(sentEmail).toBeDefined();
    expect(sentEmail?.subject).toContain('Password Reset');

    const match = sentEmail?.text.match(/token=([a-f0-9]+)/);
    expect(match).not.toBeNull();
    const resetToken = match![1];

    // Reset password with new password
    const newPassword = 'BrandNewPassword456!';
    const resetRes = await request(app).post('/api/v1/auth/reset-password').send({
      token: resetToken,
      password: newPassword,
    });

    expect(resetRes.status).toBe(200);
    expect(resetRes.body.success).toBe(true);

    // Old password should now fail
    const oldLogin = await request(app).post('/api/v1/auth/login').send({
      email: testUser.email,
      password: testUser.password,
    });
    expect(oldLogin.status).toBe(400);

    // New password should succeed
    const newLogin = await request(app).post('/api/v1/auth/login').send({
      email: testUser.email,
      password: newPassword,
    });
    expect(newLogin.status).toBe(200);
    testUser.password = newPassword;
    sessionCookie = newLogin.headers['set-cookie'][0];
  });

  it('POST /api/v1/auth/logout should revoke session in database and clear cookie', async () => {
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', sessionCookie);

    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.success).toBe(true);

    // After logout, accessing protected route with that old cookie should fail with 401
    const protectedRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', sessionCookie);

    expect(protectedRes.status).toBe(401);
  });
});
