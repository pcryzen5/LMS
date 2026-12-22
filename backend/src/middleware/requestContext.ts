import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { httpRequestDuration, httpRequestsTotal } from '../telemetry/metrics.js';
import { withSpan } from '../telemetry/tracing.js';
import { logger } from '../utils/logger.js';
import { runWithContext } from '../utils/requestContext.js';

const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;
const TRACEPARENT = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/;

function normalizePath(url: string): string {
  return url
    .split('?')[0]
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/[0-9]+(?=\/|$)/g, '/:n')
    .slice(0, 120);
}

function resolveRequestId(req: Request): string {
  const supplied = req.headers['x-request-id'];
  if (typeof supplied === 'string' && SAFE_ID.test(supplied)) return supplied;
  const tp = req.headers['traceparent'];
  if (typeof tp === 'string') {
    const m = TRACEPARENT.exec(tp);
    if (m && m[1] !== '0'.repeat(32)) return m[1];
  }
  return crypto.randomUUID();
}

/**
 * Assigns a correlation ID (X-Request-Id / W3C traceparent trace-id / random UUID), exposes it on the
 * response, binds it to AsyncLocalStorage for logs and outbox jobs, and records request metrics + an access log.
 */
export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestId = resolveRequestId(req);
  res.setHeader('X-Request-Id', requestId);
  const started = process.hrtime.bigint();

  res.on('finish', () => {
    const seconds = Number(process.hrtime.bigint() - started) / 1e9;
    // Low-cardinality route label: ids are collapsed; unmatched (404) paths are bucketed.
    const route = req.route ? normalizePath(req.originalUrl) : 'unmatched';
    httpRequestsTotal.inc({
      method: req.method,
      route,
      status: `${Math.floor(res.statusCode / 100)}xx`,
    });
    httpRequestDuration.observe({ method: req.method, route }, seconds);
    if (!req.path.endsWith('/health') && !req.path.endsWith('/ready')) {
      logger.info('http_request', {
        method: req.method,
        route,
        status: res.statusCode,
        durationMs: Math.round(seconds * 1000),
        tenantId: req.tenantId,
      });
    }
  });

  runWithContext({ requestId }, () => {
    void withSpan('http.request', { 'http.method': req.method, 'learnsphere.request_id': requestId }, () =>
      new Promise<void>((resolve) => {
        res.once('close', resolve);
        next();
      })
    );
  });
}
