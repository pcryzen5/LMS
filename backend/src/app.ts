import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import crypto from 'crypto';
import express, { Express, NextFunction, Request, Response } from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { config } from './config/index.js';
import { registerPhase4JobHandlers } from './jobs/handlers.js';
import { errorHandler } from './middleware/errorHandler.js';
import { requestContextMiddleware } from './middleware/requestContext.js';
import billingRoutes from './modules/billing/billingRoutes.js';
import billingWebhookRoutes from './modules/billing/billingWebhookRoutes.js';
import { getReadiness } from './services/readinessService.js';
import { renderMetrics } from './telemetry/metrics.js';
import { generalLimiter } from './middleware/rateLimiter.js';
import { sessionMiddleware } from './middleware/session.js';
import aiRoutes from './modules/ai/aiRoutes.js';
import analyticsRoutes from './modules/analytics/analyticsRoutes.js';
import assignmentRoutes from './modules/assessments/assignmentRoutes.js';
import quizRoutes from './modules/assessments/quizRoutes.js';
import auditRoutes from './modules/audit/auditRoutes.js';
import authRoutes from './modules/auth/authRoutes.js';
import certificateRoutes from './modules/certificates/certificateRoutes.js';
import { classRoutes, subjectRoutes } from './modules/classes/classRoutes.js';
import codingRoutes from './modules/coding/codingRoutes.js';
import class5Routes from './modules/class5/class5Routes.js';
import courseRoutes from './modules/courses/courseRoutes.js';
import lessonRoutes from './modules/courses/lessonRoutes.js';
import notificationRoutes from './modules/notifications/notificationRoutes.js';
import platformRoutes from './modules/portals/platformRoutes.js';
import portalRoutes from './modules/portals/portalRoutes.js';
import tenantRoutes from './modules/tenants/tenantRoutes.js';
import userRoutes from './modules/users/userRoutes.js';
import webhookRoutes from './modules/courses/webhookRoutes.js';


import { prisma } from './utils/prisma.js';
import { sendSuccess, sendError } from './utils/response.js';

export interface CreateAppOptions {
  spaDistDir?: string;
}

export function createApp(options: CreateAppOptions = {}): Express {
  registerPhase4JobHandlers();
  const app = express();
  app.set('trust proxy', 1);

  // 0. Correlation ID, access log, metrics and tracing hook
  app.use(requestContextMiddleware);

  // 1. Security Headers
  app.use(
    helmet({
      contentSecurityPolicy:
        config.NODE_ENV === 'production'
          ? {
              directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'", 'blob:', "'wasm-unsafe-eval'", 'https://cdn.jsdelivr.net'],
                workerSrc: ["'self'", 'blob:'],
                styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
                fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
                imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
                mediaSrc: ["'self'", 'blob:', 'https:'],
                connectSrc: ["'self'", 'https:', 'wss:', 'https://cdn.jsdelivr.net'],
                frameSrc: ["'self'", 'https:'],
              },
            }
          : false,
      crossOriginEmbedderPolicy: false,
    })
  );

  // 2. CORS
  app.use(
    cors({
      origin: config.CORS_ORIGIN,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Tenant-Id'],
    })
  );

  // 2.5 Response Compression (gzip/deflate for text & JSON responses >= 1 KB)
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (req.headers['x-no-compression']) return false;
        const contentType = String(res.getHeader('Content-Type') ?? '');
        if (/^(video|audio|image)\/|application\/pdf/i.test(contentType)) return false;
        return compression.filter(req, res);
      },
    })
  );

  // 3. Body Parsing & Cookies
  // Capture raw request body as Buffer for webhook signature verification
  app.use(express.json({
    limit: '8mb',
    verify: (req, _res, buf) => {
      (req as any).rawBody = buf;
    },
  }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  // 4. Rate Limiting
  app.use(generalLimiter);

  // 5. Session Middleware (attaches req.user and req.sessionRecord if session cookie is valid)
  app.use(sessionMiddleware);

  // 6. Health Check Endpoint (safe, reveals no secrets or connection strings)
  app.get(`${config.API_PREFIX}/health`, async (_req: Request, res: Response) => {
    try {
      // Non-sensitive query to confirm database connectivity
      await prisma.$queryRaw`SELECT 1`;
      return sendSuccess(res, {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        version: '1.0.0',
      });
    } catch {
      return sendError(res, 'Database unavailable', 503, 'SERVICE_UNAVAILABLE');
    }
  });

  // 7. API Routes
  app.get(`${config.API_PREFIX}/ready`, async (_req: Request, res: Response) => {
    const report = await getReadiness();
    return res.status(report.ready ? 200 : 503).json({ success: report.ready, data: report });
  });

  // Prometheus-format metrics. Disabled (404) unless METRICS_TOKEN is configured; bearer-token protected.
  app.get(`${config.API_PREFIX}/metrics`, (req: Request, res: Response) => {
    const expected = config.METRICS_TOKEN;
    if (!expected) {
      return sendError(res, 'The requested API endpoint was not found', 404, 'NOT_FOUND');
    }
    const header = req.headers.authorization ?? '';
    const given = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return sendError(res, 'Invalid metrics token', 401, 'UNAUTHENTICATED');
    }
    return res.type('text/plain; version=0.0.4').send(renderMetrics());
  });

  app.use(`${config.API_PREFIX}/billing`, billingRoutes);
  app.use(`${config.API_PREFIX}/auth`, authRoutes);
  app.use(`${config.API_PREFIX}/tenants`, tenantRoutes);
  app.use(`${config.API_PREFIX}/subjects`, subjectRoutes);
  app.use(`${config.API_PREFIX}/classes`, classRoutes);
  app.use(`${config.API_PREFIX}/class5`, class5Routes);
  app.use(`${config.API_PREFIX}/courses`, courseRoutes);
  app.use(`${config.API_PREFIX}/lessons`, lessonRoutes);
  app.use(`${config.API_PREFIX}/quizzes`, quizRoutes);
  app.use(`${config.API_PREFIX}/assignments`, assignmentRoutes);
  app.use(`${config.API_PREFIX}/coding-labs`, codingRoutes);
  app.use(`${config.API_PREFIX}/certificates`, certificateRoutes);
  app.use(`${config.API_PREFIX}/portals`, portalRoutes);
  app.use(`${config.API_PREFIX}/analytics`, analyticsRoutes);
  app.use(`${config.API_PREFIX}/platform`, platformRoutes);
  app.use(`${config.API_PREFIX}/notifications`, notificationRoutes);
  app.use(`${config.API_PREFIX}/ai-tutor`, aiRoutes);
  app.use(`${config.API_PREFIX}/users`, userRoutes);
  app.use(`${config.API_PREFIX}/audit`, auditRoutes);
  // Cloudflare webhook endpoint
  app.use(`${config.API_PREFIX}/webhooks/cloudflare`, webhookRoutes);
  // Billing provider webhook endpoint (signature-verified over the raw body)
  app.use(`${config.API_PREFIX}/webhooks/billing`, billingWebhookRoutes);

  // 8. SPA fallback for non-API HTML navigation when hosted behind a single server (e.g. Netlify Server)
  const spaIndexPath = options.spaDistDir
    ? path.resolve(options.spaDistDir, 'index.html')
    : null;
  if (spaIndexPath && fs.existsSync(spaIndexPath)) {
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith(config.API_PREFIX) || req.path.startsWith('/api/')) {
        return next();
      }
      if (!req.accepts('html')) {
        return next();
      }
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(spaIndexPath);
    });
  }

  // 9. 404 Route Handler
  app.use((_req: Request, res: Response) => {
    sendError(res, 'The requested API endpoint was not found', 404, 'NOT_FOUND');
  });

  // 10. Centralized Error Handler
  app.use(errorHandler);

  return app;
}
