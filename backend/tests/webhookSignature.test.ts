import crypto from 'crypto';
import { describe, it, expect } from 'vitest';
import { verifyCloudflareWebhookSignature } from '../src/integrations/cloudflare/streamProvider.js';

describe('Cloudflare Stream Webhook Signature Verification', () => {
  const secret = 'test-webhook-secret-key-1234567890';

  function generateSignatureHeader(timestamp: number, body: string, secretKey = secret): string {
    const hmac = crypto.createHmac('sha256', secretKey);
    hmac.update(`${timestamp}.${body}`);
    const sig1 = hmac.digest('hex');
    return `time=${timestamp},sig1=${sig1}`;
  }

  it('verifies a valid Cloudflare signature header with time= and sig1=', () => {
    const now = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({ event: 'ready', uid: 'vid-123' });
    const header = generateSignatureHeader(now, body);

    const isValid = verifyCloudflareWebhookSignature(body, header, secret);
    expect(isValid).toBe(true);
  });

  it('rejects an invalid signature hash', () => {
    const now = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({ event: 'ready', uid: 'vid-123' });
    const invalidHeader = `time=${now},sig1=${'a'.repeat(64)}`;

    const isValid = verifyCloudflareWebhookSignature(body, invalidHeader, secret);
    expect(isValid).toBe(false);
  });

  it('rejects a missing signature header', () => {
    const body = JSON.stringify({ event: 'ready' });
    expect(verifyCloudflareWebhookSignature(body, '', secret)).toBe(false);
  });

  it('rejects a malformed timestamp', () => {
    const body = JSON.stringify({ event: 'ready' });
    const header = `time=not-a-number,sig1=${'a'.repeat(64)}`;
    expect(verifyCloudflareWebhookSignature(body, header, secret)).toBe(false);
  });

  it('rejects an expired timestamp outside TTL window', () => {
    const now = Math.floor(Date.now() / 1000);
    const expiredTimestamp = now - 600; // 10 minutes ago (default TTL is 300s)
    const body = JSON.stringify({ event: 'ready' });
    const header = generateSignatureHeader(expiredTimestamp, body);

    expect(verifyCloudflareWebhookSignature(body, header, secret)).toBe(false);
  });

  it('rejects a future timestamp outside the allowed skew window', () => {
    const now = Math.floor(Date.now() / 1000);
    const futureTimestamp = now + 120; // 2 minutes in future (default maxSkew is 60s)
    const body = JSON.stringify({ event: 'ready' });
    const header = generateSignatureHeader(futureTimestamp, body);

    expect(verifyCloudflareWebhookSignature(body, header, secret)).toBe(false);
  });

  it('rejects when body is modified by even one byte', () => {
    const now = Math.floor(Date.now() / 1000);
    const originalBody = '{"uid":"vid-123","status":"ready"}';
    const tamperedBody = '{"uid":"vid-124","status":"ready"}';
    const header = generateSignatureHeader(now, originalBody);

    expect(verifyCloudflareWebhookSignature(tamperedBody, header, secret)).toBe(false);
  });

  it('correctly handles and validates JSON containing whitespace and newline characters', () => {
    const now = Math.floor(Date.now() / 1000);
    const formattedJsonBody = `{\n  "result": [\n    {\n      "uid": "abc-123",\n      "state": "ready"\n    }\n  ]\n}`;
    const header = generateSignatureHeader(now, formattedJsonBody);

    const isValid = verifyCloudflareWebhookSignature(formattedJsonBody, header, secret);
    expect(isValid).toBe(true);
  });
});
