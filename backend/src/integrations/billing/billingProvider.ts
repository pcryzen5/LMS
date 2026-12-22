import crypto from 'crypto';
import { z } from 'zod';
import { config } from '../../config/index.js';
import { AppError } from '../../utils/errors.js';

/**
 * Provider-neutral billing adapter.
 *
 * IMPORTANT: no payment gateway has been selected. Neither adapter below processes real payments.
 *  - UnconfiguredBillingProvider: default. Rejects webhooks and checkout with an explicit error.
 *  - MockBillingAdapter: LOCAL DEVELOPMENT / TEST ONLY. Uses an internal, self-defined HMAC format
 *    (NOT any vendor's format). Refused in production by config validation.
 * A real provider must implement BillingProvider after its current official docs are verified.
 */

export type BillingEventType =
  | 'subscription.updated'
  | 'subscription.canceled'
  | 'invoice.payment_failed'
  | 'invoice.paid';

export interface NormalizedBillingEvent {
  eventId: string;
  type: BillingEventType;
  occurredAt: Date;
  tenantId: string;
  planSlug?: string;
  status?: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'EXPIRED';
  currentPeriodEnd?: Date;
  gracePeriodEnd?: Date;
  cancelAtPeriodEnd?: boolean;
  providerCustomerId?: string;
  providerSubscriptionId?: string;
  raw: unknown;
}

export interface BillingProviderStatus {
  provider: 'unconfigured' | 'mock';
  mode: 'unconfigured' | 'mock_local_only';
  isLiveGateway: false;
  checkoutAvailable: false;
  message: string;
}

export interface BillingProvider {
  readonly name: string;
  getStatus(): BillingProviderStatus;
  verifyAndParseWebhook(rawBody: Buffer | undefined, headers: Record<string, unknown>): NormalizedBillingEvent;
  createCheckoutSession(): never;
}

const mockPayloadSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.enum([
    'subscription.updated',
    'subscription.canceled',
    'invoice.payment_failed',
    'invoice.paid',
  ]),
  occurredAt: z.string().datetime(),
  data: z.object({
    tenantId: z.string().min(1),
    planSlug: z.string().min(1).optional(),
    status: z.enum(['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED']).optional(),
    currentPeriodEnd: z.string().datetime().optional(),
    gracePeriodEnd: z.string().datetime().optional(),
    cancelAtPeriodEnd: z.boolean().optional(),
    providerCustomerId: z.string().max(200).optional(),
    providerSubscriptionId: z.string().max(200).optional(),
  }),
});

export const MOCK_SIGNATURE_HEADER = 'x-mock-billing-signature';

/** Sign a body using the mock adapter's internal format: `t=<unix>,v1=<hex(hmac_sha256(secret, "t.body"))>`. */
export function signMockBillingPayload(secret: string, body: string | Buffer, timestamp: number): string {
  const mac = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(body)
    .digest('hex');
  return `t=${timestamp},v1=${mac}`;
}

export class UnconfiguredBillingProvider implements BillingProvider {
  readonly name = 'unconfigured';

  getStatus(): BillingProviderStatus {
    return {
      provider: 'unconfigured',
      mode: 'unconfigured',
      isLiveGateway: false,
      checkoutAvailable: false,
      message:
        'No billing gateway is configured. Plans are assigned manually by a platform administrator; no payments are processed.',
    };
  }

  verifyAndParseWebhook(): NormalizedBillingEvent {
    throw new AppError(
      'Billing webhooks are not accepted: no billing provider is configured.',
      503,
      'BILLING_PROVIDER_UNCONFIGURED'
    );
  }

  createCheckoutSession(): never {
    throw new AppError(
      'Online checkout is unavailable: no billing gateway is configured. Contact the platform administrator to change your plan.',
      503,
      'BILLING_PROVIDER_UNCONFIGURED'
    );
  }
}

export class MockBillingAdapter implements BillingProvider {
  readonly name = 'mock';

  getStatus(): BillingProviderStatus {
    return {
      provider: 'mock',
      mode: 'mock_local_only',
      isLiveGateway: false,
      checkoutAvailable: false,
      message:
        'Local mock billing adapter (development/test only). It accepts signed test webhooks but does not process payments.',
    };
  }

  verifyAndParseWebhook(
    rawBody: Buffer | undefined,
    headers: Record<string, unknown>
  ): NormalizedBillingEvent {
    const secret = config.BILLING_MOCK_WEBHOOK_SECRET;
    if (!secret) {
      throw new AppError('Mock billing secret missing', 503, 'BILLING_PROVIDER_UNCONFIGURED');
    }
    if (!rawBody || rawBody.length === 0) {
      throw new AppError('Empty webhook body', 400, 'BAD_REQUEST');
    }

    const header = headers[MOCK_SIGNATURE_HEADER];
    if (typeof header !== 'string') {
      throw new AppError('Missing webhook signature', 401, 'INVALID_WEBHOOK_SIGNATURE');
    }
    const parts = Object.fromEntries(
      header.split(',').map((p) => {
        const idx = p.indexOf('=');
        return [p.slice(0, idx).trim(), p.slice(idx + 1).trim()];
      })
    );
    const ts = Number(parts.t);
    const provided = parts.v1;
    if (!Number.isInteger(ts) || typeof provided !== 'string' || !/^[0-9a-f]{64}$/i.test(provided)) {
      throw new AppError('Malformed webhook signature', 401, 'INVALID_WEBHOOK_SIGNATURE');
    }

    // Replay window (both directions, to also bound clock skew)
    const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - ts);
    if (ageSeconds > config.BILLING_WEBHOOK_TOLERANCE_SECONDS) {
      throw new AppError('Webhook timestamp outside tolerance', 401, 'INVALID_WEBHOOK_SIGNATURE');
    }

    const expected = Buffer.from(signMockBillingPayload(secret, rawBody, ts).split('v1=')[1], 'hex');
    const given = Buffer.from(provided, 'hex');
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
      throw new AppError('Invalid webhook signature', 401, 'INVALID_WEBHOOK_SIGNATURE');
    }

    let json: unknown;
    try {
      json = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw AppError.badRequest('Webhook body is not valid JSON');
    }
    const parsed = mockPayloadSchema.safeParse(json);
    if (!parsed.success) {
      throw AppError.validation('Webhook payload failed validation', parsed.error.issues.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      })));
    }
    const p = parsed.data;
    return {
      eventId: p.id,
      type: p.type,
      occurredAt: new Date(p.occurredAt),
      tenantId: p.data.tenantId,
      planSlug: p.data.planSlug,
      status: p.data.status,
      currentPeriodEnd: p.data.currentPeriodEnd ? new Date(p.data.currentPeriodEnd) : undefined,
      gracePeriodEnd: p.data.gracePeriodEnd ? new Date(p.data.gracePeriodEnd) : undefined,
      cancelAtPeriodEnd: p.data.cancelAtPeriodEnd,
      providerCustomerId: p.data.providerCustomerId,
      providerSubscriptionId: p.data.providerSubscriptionId,
      raw: p,
    };
  }

  createCheckoutSession(): never {
    throw new AppError(
      'The local mock billing adapter cannot take payments.',
      503,
      'BILLING_PROVIDER_UNCONFIGURED'
    );
  }
}

let cached: BillingProvider | null = null;

export function getBillingProvider(): BillingProvider {
  if (!cached) {
    cached = config.BILLING_PROVIDER === 'mock' ? new MockBillingAdapter() : new UnconfiguredBillingProvider();
  }
  return cached;
}
