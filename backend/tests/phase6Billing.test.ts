import { BillingEventStatus, OutboxStatus } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config/index.js';
import {
  MOCK_SIGNATURE_HEADER,
  signMockBillingPayload,
  UnconfiguredBillingProvider,
} from '../src/integrations/billing/billingProvider.js';
import { enqueueOutboxJob, processPendingOutboxJobs, registerJobHandler, unregisterJobHandler } from '../src/jobs/queueManager.js';
import { computeAccessState } from '../src/services/billing/entitlementService.js';
import { logger } from '../src/utils/logger.js';
import { prisma } from '../src/utils/prisma.js';
import { runWithContext } from '../src/utils/requestContext.js';

const app = createApp();
const run = `p6${Date.now()}`;
const DAY = 24 * 60 * 60 * 1000;

const createdTenantIds: string[] = [];
const createdPlanIds: string[] = [];

async function login(email: string, password: string): Promise<string> {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return (res.headers['set-cookie'] as unknown as string[])[0];
}

function postWebhook(body: object, opts: { secret?: string; ts?: number; omitSignature?: boolean } = {}) {
  const raw = JSON.stringify(body);
  const ts = opts.ts ?? Math.floor(Date.now() / 1000);
  const sig = signMockBillingPayload(opts.secret ?? config.BILLING_MOCK_WEBHOOK_SECRET!, raw, ts);
  const req = request(app).post('/api/v1/webhooks/billing').set('Content-Type', 'application/json');
  if (!opts.omitSignature) req.set(MOCK_SIGNATURE_HEADER, sig);
  return req.send(raw);
}

function event(id: string, type: string, tenantId: string, occurredAt: Date, data: Record<string, unknown> = {}) {
  return { id, type, occurredAt: occurredAt.toISOString(), data: { tenantId, ...data } };
}

describe('Phase 6: billing, entitlements, hardening (real PostgreSQL)', () => {
  let platformCookie: string;
  let studentCookie: string;
  let limitedPlanSlug: string;
  let tenantCounter = 0;

  /** Create a fresh tenant (platform admin becomes owner) on the limited plan; session switches to it. */
  async function newLimitedTenant(): Promise<{ tenantId: string; cookie: string }> {
    const cookie = await login('admin@gmail.com', 'Admin1234!');
    const res = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', cookie)
      .send({ name: `P6 Tenant ${run} ${++tenantCounter}`, slug: `${run}-t${tenantCounter}` });
    expect(res.status).toBe(201);
    const id = res.body.data.tenant.id as string;
    createdTenantIds.push(id);
    const assign = await request(app)
      .put(`/api/v1/platform/tenants/${id}/subscription`)
      .set('Cookie', cookie)
      .send({
        planSlug: limitedPlanSlug,
        status: 'ACTIVE',
        currentPeriodEnd: new Date(Date.now() + 30 * DAY).toISOString(),
      });
    expect(assign.status).toBe(200);
    return { tenantId: id, cookie };
  }

  async function setSubscription(
    id: string,
    cookie: string,
    body: { status: string; currentPeriodEnd: Date; gracePeriodEnd?: Date | null }
  ) {
    const res = await request(app)
      .put(`/api/v1/platform/tenants/${id}/subscription`)
      .set('Cookie', cookie)
      .send({
        planSlug: limitedPlanSlug,
        status: body.status,
        currentPeriodEnd: body.currentPeriodEnd.toISOString(),
        gracePeriodEnd: body.gracePeriodEnd ? body.gracePeriodEnd.toISOString() : null,
      });
    expect(res.status).toBe(200);
    return res;
  }

  const member = (id: string, cookie: string, email: string, role: string) =>
    request(app)
      .post(`/api/v1/tenants/${id}/members`)
      .set('Cookie', cookie)
      .send({ email, firstName: 'P6', lastName: 'Test', role });

  const course = (cookie: string, slug: string) =>
    request(app).post('/api/v1/courses').set('Cookie', cookie).send({ title: `Course ${slug}`, slug });

  let tempStudentEmail: string | null = null;

  beforeAll(async () => {
    platformCookie = await login('admin@gmail.com', 'Admin1234!');

    const tempTenantRes = await request(app)
      .post('/api/v1/tenants')
      .set('Cookie', platformCookie)
      .send({ name: `P6 Student Tenant ${run}`, slug: `p6-student-${run}` });
    expect(tempTenantRes.status).toBe(201);
    const tempTenantId = tempTenantRes.body.data.tenant.id;
    createdTenantIds.push(tempTenantId);

    tempStudentEmail = `p6.student.${run}@example.com`;
    const stuRes = await request(app)
      .post(`/api/v1/tenants/${tempTenantId}/members`)
      .set('Cookie', platformCookie)
      .send({
        email: tempStudentEmail,
        firstName: 'P6',
        lastName: 'Student',
        password: 'Student1234!',
        role: 'STUDENT',
        mustChangePassword: false,
      });
    expect(stuRes.status).toBe(201);
    studentCookie = await login(tempStudentEmail, 'Student1234!');

    limitedPlanSlug = `limited-${run}`;
    const res = await request(app)
      .post('/api/v1/platform/plans')
      .set('Cookie', platformCookie)
      .send({
        slug: limitedPlanSlug,
        name: 'Limited Test Plan',
        entitlements: [
          { key: 'max_students', limitValue: 2 },
          { key: 'max_teachers', limitValue: 1 },
          { key: 'max_courses', limitValue: 2 },
          { key: 'max_video_assets', limitValue: 10 },
          { key: 'max_video_uploads_per_day', limitValue: 2 },
          { key: 'feature_ai_tutor', enabled: false },
          { key: 'feature_coding_labs', enabled: false },
        ],
      });
    expect(res.status).toBe(201);
    createdPlanIds.push(res.body.data.plan.id);
  });

  afterAll(async () => {
    await prisma.billingWebhookEvent.deleteMany({ where: { tenantId: { in: createdTenantIds } } });
    for (const id of createdTenantIds) {
      await prisma.tenant.delete({ where: { id } }).catch(() => null);
    }
    await prisma.plan.deleteMany({ where: { id: { in: createdPlanIds } } }).catch(() => null);
    if (tempStudentEmail) {
      await prisma.user.deleteMany({ where: { email: tempStudentEmail } }).catch(() => null);
    }
  });

  // ---------------------------------------------------------------- pure logic
  describe('computeAccessState (pure)', () => {
    const now = new Date('2026-01-10T00:00:00Z');
    const future = new Date('2026-02-01T00:00:00Z');
    const past = new Date('2026-01-01T00:00:00Z');
    it('maps subscription states to access states', () => {
      expect(computeAccessState(null, now)).toBe('NONE');
      expect(computeAccessState({ status: 'ACTIVE', currentPeriodEnd: future, gracePeriodEnd: null }, now)).toBe('FULL');
      expect(computeAccessState({ status: 'TRIALING', currentPeriodEnd: past, gracePeriodEnd: null }, now)).toBe('READ_ONLY');
      expect(computeAccessState({ status: 'PAST_DUE', currentPeriodEnd: past, gracePeriodEnd: future }, now)).toBe('GRACE');
      expect(computeAccessState({ status: 'PAST_DUE', currentPeriodEnd: future, gracePeriodEnd: past }, now)).toBe('READ_ONLY');
      expect(computeAccessState({ status: 'PAST_DUE', currentPeriodEnd: future, gracePeriodEnd: null }, now)).toBe('READ_ONLY');
      expect(computeAccessState({ status: 'CANCELED', currentPeriodEnd: future, gracePeriodEnd: null }, now)).toBe('FULL');
      expect(computeAccessState({ status: 'CANCELED', currentPeriodEnd: past, gracePeriodEnd: null }, now)).toBe('READ_ONLY');
      expect(computeAccessState({ status: 'EXPIRED', currentPeriodEnd: future, gracePeriodEnd: null }, now)).toBe('READ_ONLY');
    });
  });

  describe('UnconfiguredBillingProvider', () => {
    it('is explicitly not live and rejects webhooks/checkout', () => {
      const p = new UnconfiguredBillingProvider();
      expect(p.getStatus().isLiveGateway).toBe(false);
      expect(() => p.verifyAndParseWebhook()).toThrow(/no billing provider is configured/i);
      expect(() => p.createCheckoutSession()).toThrow(/no billing gateway/i);
    });
  });

  // ---------------------------------------------------------------- seat/course limits
  describe('seat and course entitlement enforcement', () => {
    it('new tenants get a trial subscription automatically (seeded trial plan)', async () => {
      const cookie = await login('admin@gmail.com', 'Admin1234!');
      const res = await request(app)
        .post('/api/v1/tenants')
        .set('Cookie', cookie)
        .send({ name: `P6 Trial ${run}`, slug: `${run}-trial` });
      expect(res.status).toBe(201);
      createdTenantIds.push(res.body.data.tenant.id);
      const sub = await request(app).get('/api/v1/billing/subscription').set('Cookie', cookie);
      expect(sub.status).toBe(200);
      expect(sub.body.data.subscription.status).toBe('TRIALING');
      expect(sub.body.data.subscription.accessState).toBe('FULL');
      expect(sub.body.data.provider.isLiveGateway).toBe(false);
    });

    it('blocks the 3rd student with 403 ENTITLEMENT_LIMIT_REACHED and the 2nd teacher', async () => {
      const t = await newLimitedTenant();
      expect((await member(t.tenantId, t.cookie, `s1-${run}-a@example.test`, 'STUDENT')).status).toBe(201);
      expect((await member(t.tenantId, t.cookie, `s2-${run}-a@example.test`, 'STUDENT')).status).toBe(201);
      const third = await member(t.tenantId, t.cookie, `s3-${run}-a@example.test`, 'STUDENT');
      expect(third.status).toBe(403);
      expect(third.body.error.code).toBe('ENTITLEMENT_LIMIT_REACHED');
      expect(third.body.error.details.limit).toBe(2);

      expect((await member(t.tenantId, t.cookie, `t1-${run}-a@example.test`, 'TEACHER')).status).toBe(201);
      const t2 = await member(t.tenantId, t.cookie, `t2-${run}-a@example.test`, 'TEACHER');
      expect(t2.status).toBe(403);
      expect(t2.body.error.code).toBe('ENTITLEMENT_LIMIT_REACHED');

      // Admin seats are not metered
      expect((await member(t.tenantId, t.cookie, `adm-${run}-a@example.test`, 'TENANT_ADMIN')).status).toBe(201);

      const user = await prisma.user.findUnique({ where: { email: `s3-${run}-a@example.test` } });
      expect(user).toBeNull(); // rejected before an orphan account is created
    });

    it('is race-safe: concurrent student creation never exceeds the limit', async () => {
      const t = await newLimitedTenant();
      const results = await Promise.all(
        [1, 2, 3, 4, 5].map((i) => member(t.tenantId, t.cookie, `race${i}-${run}@example.test`, 'STUDENT'))
      );
      const ok = results.filter((r) => r.status === 201).length;
      const blocked = results.filter((r) => r.status === 403).length;
      expect(ok).toBe(2);
      expect(blocked).toBe(3);
      const count = await prisma.tenantMembership.count({ where: { tenantId: t.tenantId, role: 'STUDENT', isActive: true } });
      expect(count).toBe(2);
    });

    it('blocks reactivating/promoting into a full seat class via PATCH', async () => {
      const t = await newLimitedTenant();
      const a = await member(t.tenantId, t.cookie, `pa-${run}@example.test`, 'STUDENT');
      await member(t.tenantId, t.cookie, `pb-${run}@example.test`, 'STUDENT');
      const tch = await member(t.tenantId, t.cookie, `pc-${run}@example.test`, 'TEACHER');
      // Deactivate student A (frees a seat), fill it, then reactivation must fail.
      expect((await request(app).patch(`/api/v1/tenants/${t.tenantId}/members/${a.body.data.id}`).set('Cookie', t.cookie).send({ isActive: false })).status).toBe(200);
      expect((await member(t.tenantId, t.cookie, `pd-${run}@example.test`, 'STUDENT')).status).toBe(201);
      const react = await request(app).patch(`/api/v1/tenants/${t.tenantId}/members/${a.body.data.id}`).set('Cookie', t.cookie).send({ isActive: true });
      expect(react.status).toBe(403);
      expect(react.body.error.code).toBe('ENTITLEMENT_LIMIT_REACHED');
      const promote = await request(app).patch(`/api/v1/tenants/${t.tenantId}/members/${tch.body.data.id}`).set('Cookie', t.cookie).send({ role: 'STUDENT' });
      expect(promote.status).toBe(403);
    });

    it('blocks the 3rd course with 403 and keeps counts correct under concurrency', async () => {
      const t = await newLimitedTenant();
      const results = await Promise.all([1, 2, 3, 4].map((i) => course(t.cookie, `race-${run}-${i}`)));
      expect(results.filter((r) => r.status === 201).length).toBe(2);
      const blocked = results.filter((r) => r.status === 403);
      expect(blocked.length).toBe(2);
      expect(blocked[0].body.error.code).toBe('ENTITLEMENT_LIMIT_REACHED');
      expect(await prisma.course.count({ where: { tenantId: t.tenantId } })).toBe(2);
    });

    it('reports usage vs limits to the tenant admin and hides billing from students', async () => {
      const t = await newLimitedTenant();
      await member(t.tenantId, t.cookie, `u1-${run}@example.test`, 'STUDENT');
      await course(t.cookie, `usage-${run}`);
      const res = await request(app).get('/api/v1/billing/subscription').set('Cookie', t.cookie);
      expect(res.status).toBe(200);
      expect(res.body.data.usage.students).toEqual({ used: 1, limit: 2 });
      expect(res.body.data.usage.courses).toEqual({ used: 1, limit: 2 });
      expect(res.body.data.entitlements.features.feature_ai_tutor).toBe(false);
      expect(JSON.stringify(res.body)).not.toMatch(/secret|passwordHash/i);

      const denied = await request(app).get('/api/v1/billing/subscription').set('Cookie', studentCookie);
      expect(denied.status).toBe(403);
      const unauth = await request(app).get('/api/v1/billing/subscription');
      expect(unauth.status).toBe(401);
    });
  });

  // ---------------------------------------------------------------- features and quotas
  describe('feature flags and usage quotas', () => {
    it('returns 403 FEATURE_NOT_ENTITLED for AI tutor chat and coding exercise creation', async () => {
      const t = await newLimitedTenant();
      const ai = await request(app).post('/api/v1/ai-tutor/chat').set('Cookie', t.cookie).send({ message: 'hello' });
      expect(ai.status).toBe(403);
      expect(ai.body.error.code).toBe('FEATURE_NOT_ENTITLED');
      const coding = await request(app).post('/api/v1/coding-labs').set('Cookie', t.cookie).send({});
      expect(coding.status).toBe(403);
      expect(coding.body.error.code).toBe('FEATURE_NOT_ENTITLED');
    });

    it('returns 429 QUOTA_EXCEEDED after the daily video upload quota and records usage', async () => {
      const t = await newLimitedTenant();
      const up = () => request(app).post('/api/v1/courses/media/direct-upload').set('Cookie', t.cookie).send({ title: 'clip' });
      expect((await up()).status).toBe(201);
      expect((await up()).status).toBe(201);
      const third = await up();
      expect(third.status).toBe(429);
      expect(third.body.error.code).toBe('QUOTA_EXCEEDED');
      const usage = await prisma.usageRecord.findFirst({ where: { tenantId: t.tenantId, metric: 'video_uploads' } });
      expect(usage?.quantity).toBe(2);
    });
  });

  // ---------------------------------------------------------------- read-only / grace
  describe('subscription read-only and grace enforcement', () => {
    it('blocks writes with 402 when expired/canceled/unpaid but keeps data readable and intact', async () => {
      const t = await newLimitedTenant();
      expect((await course(t.cookie, `ro-${run}-1`)).status).toBe(201);

      await setSubscription(t.tenantId, t.cookie, { status: 'EXPIRED', currentPeriodEnd: new Date(Date.now() + DAY) });
      const blocked = await course(t.cookie, `ro-${run}-2`);
      expect(blocked.status).toBe(402);
      expect(blocked.body.error.code).toBe('SUBSCRIPTION_READ_ONLY');
      expect((await member(t.tenantId, t.cookie, `ro-${run}@example.test`, 'STUDENT')).status).toBe(402);
      expect((await request(app).post('/api/v1/courses/media/direct-upload').set('Cookie', t.cookie).send({ title: 'x' })).status).toBe(402);

      const list = await request(app).get('/api/v1/courses').set('Cookie', t.cookie);
      expect(list.status).toBe(200);
      expect(await prisma.course.count({ where: { tenantId: t.tenantId } })).toBe(1);

      const sub = await request(app).get('/api/v1/billing/subscription').set('Cookie', t.cookie);
      expect(sub.body.data.subscription.accessState).toBe('READ_ONLY');

      // Trial ended
      await setSubscription(t.tenantId, t.cookie, { status: 'TRIALING', currentPeriodEnd: new Date(Date.now() - DAY) });
      expect((await course(t.cookie, `ro-${run}-3`)).status).toBe(402);
      // Canceled, paid period over
      await setSubscription(t.tenantId, t.cookie, { status: 'CANCELED', currentPeriodEnd: new Date(Date.now() - DAY) });
      expect((await course(t.cookie, `ro-${run}-4`)).status).toBe(402);
      // Canceled but still inside the paid period => writes allowed
      await setSubscription(t.tenantId, t.cookie, { status: 'CANCELED', currentPeriodEnd: new Date(Date.now() + DAY) });
      expect((await course(t.cookie, `ro-${run}-5`)).status).toBe(201);
    });

    it('allows writes during PAST_DUE grace and blocks after it elapses; recovery restores writes', async () => {
      const t = await newLimitedTenant();
      await setSubscription(t.tenantId, t.cookie, {
        status: 'PAST_DUE',
        currentPeriodEnd: new Date(Date.now() - DAY),
        gracePeriodEnd: new Date(Date.now() + 2 * DAY),
      });
      const sub = await request(app).get('/api/v1/billing/subscription').set('Cookie', t.cookie);
      expect(sub.body.data.subscription.accessState).toBe('GRACE');
      expect((await course(t.cookie, `gr-${run}-1`)).status).toBe(201);

      await setSubscription(t.tenantId, t.cookie, {
        status: 'PAST_DUE',
        currentPeriodEnd: new Date(Date.now() - 3 * DAY),
        gracePeriodEnd: new Date(Date.now() - DAY),
      });
      expect((await course(t.cookie, `gr-${run}-2`)).status).toBe(402);

      await setSubscription(t.tenantId, t.cookie, { status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 30 * DAY) });
      expect((await course(t.cookie, `gr-${run}-3`)).status).toBe(201);
    });

    it('tenant without any subscription is read-only (402)', async () => {
      const t = await newLimitedTenant();
      await prisma.tenantSubscription.delete({ where: { tenantId: t.tenantId } });
      const res = await course(t.cookie, `none-${run}`);
      expect(res.status).toBe(402);
      expect(res.body.error.details.accessState).toBe('NONE');
    });

    it('checkout is honestly unavailable (503 BILLING_PROVIDER_UNCONFIGURED)', async () => {
      const t = await newLimitedTenant();
      const res = await request(app).post('/api/v1/billing/checkout').set('Cookie', t.cookie).send({});
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('BILLING_PROVIDER_UNCONFIGURED');
    });
  });

  // ---------------------------------------------------------------- webhooks
  describe('billing webhooks (signature, idempotency, ordering)', () => {
    let wTenant: string;
    let wCookie: string;
    beforeAll(async () => {
      const t = await newLimitedTenant();
      wTenant = t.tenantId;
      wCookie = t.cookie;
    });

    it('rejects missing, wrong, malformed and stale signatures without touching state', async () => {
      const body = event(`bad-${run}`, 'invoice.payment_failed', wTenant, new Date());
      expect((await postWebhook(body, { omitSignature: true })).status).toBe(401);
      expect((await postWebhook(body, { secret: 'a-completely-different-secret-value' })).status).toBe(401);
      expect((await postWebhook(body, { ts: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(401);
      const malformed = await request(app)
        .post('/api/v1/webhooks/billing')
        .set('Content-Type', 'application/json')
        .set(MOCK_SIGNATURE_HEADER, 'garbage')
        .send(JSON.stringify(body));
      expect(malformed.status).toBe(401);
      expect(malformed.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
      expect(await prisma.billingWebhookEvent.count({ where: { eventId: `bad-${run}` } })).toBe(0);
      const sub = await prisma.tenantSubscription.findUnique({ where: { tenantId: wTenant } });
      expect(sub?.status).toBe('ACTIVE');
    });

    it('applies payment_failed once (PAST_DUE + grace) and treats redelivery as a duplicate', async () => {
      const at = new Date(Date.now() - 5000);
      const body = event(`fail-${run}`, 'invoice.payment_failed', wTenant, at);
      const first = await postWebhook(body);
      expect(first.status).toBe(200);
      expect(first.body.data).toMatchObject({ duplicate: false, status: 'PROCESSED' });
      const sub = await prisma.tenantSubscription.findUnique({ where: { tenantId: wTenant } });
      expect(sub?.status).toBe('PAST_DUE');
      expect(sub?.gracePeriodEnd).not.toBeNull();

      const again = await postWebhook(body);
      expect(again.status).toBe(200);
      expect(again.body.data).toMatchObject({ duplicate: true, status: 'PROCESSED' });
      expect(await prisma.billingWebhookEvent.count({ where: { eventId: `fail-${run}` } })).toBe(1);
    });

    it('ignores stale (out-of-order) events and applies newer ones', async () => {
      const stale = await postWebhook(event(`stale-${run}`, 'invoice.paid', wTenant, new Date(Date.now() - 60 * 60 * 1000)));
      expect(stale.status).toBe(200);
      expect(stale.body.data.status).toBe('IGNORED');
      expect((await prisma.tenantSubscription.findUnique({ where: { tenantId: wTenant } }))?.status).toBe('PAST_DUE');

      const paid = await postWebhook(
        event(`paid-${run}`, 'invoice.paid', wTenant, new Date(), { currentPeriodEnd: new Date(Date.now() + 30 * DAY).toISOString() })
      );
      expect(paid.body.data.status).toBe('PROCESSED');
      const sub = await prisma.tenantSubscription.findUnique({ where: { tenantId: wTenant } });
      expect(sub?.status).toBe('ACTIVE');
      expect(sub?.gracePeriodEnd).toBeNull();
    });

    it('handles cancellation, and concurrent delivery of the same event applies it exactly once', async () => {
      const body = event(`cancel-${run}`, 'subscription.canceled', wTenant, new Date(Date.now() + 1000), {
        currentPeriodEnd: new Date(Date.now() + 10 * DAY).toISOString(),
      });
      const results = await Promise.all([1, 2, 3, 4, 5].map(() => postWebhook(body)));
      expect(results.every((r) => r.status === 200)).toBe(true);
      expect(results.filter((r) => r.body.data.duplicate === false).length).toBe(1);
      expect(await prisma.billingWebhookEvent.count({ where: { eventId: `cancel-${run}` } })).toBe(1);
      const sub = await prisma.tenantSubscription.findUnique({ where: { tenantId: wTenant } });
      expect(sub?.status).toBe('CANCELED');
      expect(sub?.canceledAt).not.toBeNull();
    });

    it('records unknown tenants as IGNORED and unknown plans as FAILED (retryable) without changing state', async () => {
      const unknownTenant = await postWebhook(
        event(`ghost-${run}`, 'invoice.paid', '00000000-0000-4000-8000-000000000000', new Date())
      );
      expect(unknownTenant.body.data.status).toBe('IGNORED');

      const before = await prisma.tenantSubscription.findUnique({ where: { tenantId: wTenant } });
      const badPlan = await postWebhook(
        event(`badplan-${run}`, 'subscription.updated', wTenant, new Date(Date.now() + 5000), { planSlug: 'does-not-exist' })
      );
      expect(badPlan.status).toBe(400);
      const ledger = await prisma.billingWebhookEvent.findFirst({ where: { eventId: `badplan-${run}` } });
      expect(ledger?.status).toBe(BillingEventStatus.FAILED);
      const after = await prisma.tenantSubscription.findUnique({ where: { tenantId: wTenant } });
      expect(after?.planId).toBe(before?.planId);
      expect(after?.lastBillingEventAt?.getTime()).toBe(before?.lastBillingEventAt?.getTime());
    });

    it('rejects structurally invalid payloads with 400 after signature verification', async () => {
      const res = await postWebhook({ id: `inv-${run}`, type: 'nope', occurredAt: 'x', data: {} });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('platform admin can list billing events; students cannot', async () => {
      const ok = await request(app).get('/api/v1/platform/billing-events').set('Cookie', wCookie);
      expect(ok.status).toBe(200);
      expect(ok.body.data.events.length).toBeGreaterThan(0);
      expect(JSON.stringify(ok.body)).not.toContain('payload');
      const denied = await request(app).get('/api/v1/platform/billing-events').set('Cookie', studentCookie);
      expect(denied.status).toBe(403);
    });
  });

  // ---------------------------------------------------------------- platform plan admin
  describe('platform plan/subscription management', () => {
    it('requires platform admin and validates input', async () => {
      expect((await request(app).get('/api/v1/platform/plans').set('Cookie', studentCookie)).status).toBe(403);
      expect((await request(app).post('/api/v1/platform/plans').set('Cookie', studentCookie).send({ slug: 'x-x', name: 'xx' })).status).toBe(403);
      const dup = await request(app).post('/api/v1/platform/plans').set('Cookie', platformCookie).send({ slug: limitedPlanSlug, name: 'dup' });
      expect(dup.status).toBe(409);
      const bad = await request(app).post('/api/v1/platform/plans').set('Cookie', platformCookie).send({ slug: 'Bad Slug', name: 'x' });
      expect(bad.status).toBe(400);
      const badKey = await request(app).post('/api/v1/platform/plans').set('Cookie', platformCookie).send({ slug: `k-${run}`, name: 'kk', entitlements: [{ key: 'made_up', limitValue: 1 }] });
      expect(badKey.status).toBe(400);
    });

    it('updates entitlements and the change is enforced immediately', async () => {
      const t = await newLimitedTenant();
      const plans = await request(app).get('/api/v1/platform/plans').set('Cookie', platformCookie);
      const plan = plans.body.data.plans.find((p: { slug: string }) => p.slug === limitedPlanSlug);
      const upd = await request(app).patch(`/api/v1/platform/plans/${plan.id}`).set('Cookie', platformCookie).send({ entitlements: [{ key: 'max_courses', limitValue: 0 }] });
      expect(upd.status).toBe(200);
      expect((await course(t.cookie, `zero-${run}`)).status).toBe(403);
      await request(app).patch(`/api/v1/platform/plans/${plan.id}`).set('Cookie', platformCookie).send({ entitlements: [{ key: 'max_courses', limitValue: 2 }] });
      expect((await course(t.cookie, `zero-${run}-b`)).status).toBe(201);
      const subs = await request(app).get('/api/v1/platform/subscriptions').set('Cookie', platformCookie);
      expect(subs.status).toBe(200);
      expect(subs.body.data.subscriptions.length).toBeGreaterThan(0);
    });
  });

  // ---------------------------------------------------------------- readiness / observability
  describe('readiness, metrics, correlation IDs, redaction', () => {
    it('GET /api/v1/ready reports dependency checks without leaking secrets', async () => {
      const res = await request(app).get('/api/v1/ready');
      expect(res.status).toBe(200);
      expect(res.body.data.ready).toBe(true);
      expect(res.body.data.checks.database).toBe('up');
      expect(['up', 'not_configured']).toContain(res.body.data.checks.redis);
      expect(res.body.data.checks.queue.driver).toMatch(/bullmq|local/);
      const s = JSON.stringify(res.body);
      expect(s).not.toMatch(/postgres(ql)?:\/\//i);
      expect(s).not.toContain(config.SESSION_SECRET);
      expect(s).not.toContain('redis://');
    });

    it('/ready flips to 503 shutting_down once shutdown has begun', async () => {
      const lifecycle = await import('../src/utils/lifecycle.js');
      const mod = await import('../src/services/readinessService.js');
      lifecycle.beginShutdown();
      try {
        const res = await request(app).get('/api/v1/ready');
        expect(res.status).toBe(503);
        expect(res.body.data.status).toBe('shutting_down');
        const report = await mod.getReadiness();
        expect(report.ready).toBe(false);
        // liveness stays healthy while draining
        expect((await request(app).get('/api/v1/health')).status).toBe(200);
      } finally {
        lifecycle.resetShutdownForTests();
      }
    });

    it('echoes a safe X-Request-Id, generates one otherwise, and ignores unsafe values', async () => {
      const a = await request(app).get('/api/v1/health').set('X-Request-Id', 'client-req-12345');
      expect(a.headers['x-request-id']).toBe('client-req-12345');
      const b = await request(app).get('/api/v1/health');
      expect(b.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      const c = await request(app).get('/api/v1/health').set('X-Request-Id', 'bad id\twith spaces!');
      expect(c.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      const d = await request(app)
        .get('/api/v1/health')
        .set('traceparent', '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01');
      expect(d.headers['x-request-id']).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    });

    it('/metrics is token-protected and exposes Prometheus text', async () => {
      expect((await request(app).get('/api/v1/metrics')).status).toBe(401);
      expect((await request(app).get('/api/v1/metrics').set('Authorization', 'Bearer wrong-token-wrong-token')).status).toBe(401);
      const ok = await request(app).get('/api/v1/metrics').set('Authorization', `Bearer ${config.METRICS_TOKEN}`);
      expect(ok.status).toBe(200);
      expect(ok.text).toContain('learnsphere_http_requests_total');
      expect(ok.text).toContain('learnsphere_http_request_duration_seconds_bucket');
      expect(ok.text).not.toContain(config.SESSION_SECRET);
    });

    it('logger attaches the correlation id and redacts secrets and PII', () => {
      const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      runWithContext({ requestId: 'corr-test-0001' }, () =>
        logger.info('probe', { email: 'a@b.c', password: 'pw', nested: { token: 't', signature: 's', ok: 1 } })
      );
      const line = spy.mock.calls.map((c) => String(c[0])).join('\n');
      spy.mockRestore();
      expect(line).toContain('probe');
      expect(line).not.toContain('a@b.c');
      expect(line).not.toContain('"pw"');
      expect(line).toContain('[REDACTED]');
      expect(line).toContain('"ok":1');
    });

    it('propagates the correlation id into outbox job payloads and handler context', async () => {
      const tenant = await prisma.tenant.create({ data: { name: `P6 Outbox ${run}`, slug: `${run}-outbox` } });
      createdTenantIds.push(tenant.id);
      let seen: string | undefined;
      registerJobHandler('p6-queue', 'CORR_JOB', async () => {
        const { getCorrelationId } = await import('../src/utils/requestContext.js');
        seen = getCorrelationId();
      });
      try {
        const { job } = await runWithContext({ requestId: 'corr-outbox-0001' }, () =>
          enqueueOutboxJob({ tenantId: tenant.id, queueName: 'p6-queue', jobName: 'CORR_JOB', idempotencyKey: `k-${run}`, payload: { a: 1 }, deferProcessing: true })
        );
        expect((job.payload as Record<string, unknown>)._correlationId).toBe('corr-outbox-0001');
        await processPendingOutboxJobs({ tenantId: tenant.id, ignoreSchedule: true });
        const done = await prisma.outboxJob.findUnique({ where: { id: job.id } });
        expect(done?.status).toBe(OutboxStatus.PROCESSED);
        expect(seen).toBe('corr-outbox-0001');
      } finally {
        unregisterJobHandler('p6-queue', 'CORR_JOB');
      }
    });
  });
});
