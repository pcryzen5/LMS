import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

const app = createApp();

describe('Health Check API', () => {

  it('GET /api/v1/health should return status healthy without leaking secrets', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('healthy');
    expect(res.body.data.version).toBe('1.0.0');

    // Confirm no secrets or connection strings are present
    const bodyStr = JSON.stringify(res.body);
    expect(bodyStr).not.toContain('postgres');
    expect(bodyStr).not.toContain('password');
    expect(bodyStr).not.toContain('secret');
  });

  it('GET /api/v1/non-existent-route should return 404 with structured error', async () => {
    const res = await request(app).get('/api/v1/non-existent-route');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
