import rateLimit from 'express-rate-limit';
import { config } from '../config/index.js';
import { sendError } from '../utils/response.js';

const isNonProduction = config.NODE_ENV === 'development' || config.NODE_ENV === 'test';

const generalMax = isNonProduction
  ? Math.max(config.RATE_LIMIT_MAX_REQUESTS, 2000)
  : config.RATE_LIMIT_MAX_REQUESTS;

const authMax = isNonProduction
  ? Math.max(config.AUTH_RATE_LIMIT_MAX, 200)
  : config.AUTH_RATE_LIMIT_MAX;

export const generalLimiter = rateLimit({
  windowMs: config.RATE_LIMIT_WINDOW_MS,
  max: generalMax,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    sendError(res, 'Too many requests, please try again later.', 429, 'RATE_LIMITED');
  },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: authMax,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    sendError(
      res,
      'Too many authentication attempts. Please wait 15 minutes before trying again.',
      429,
      'RATE_LIMITED'
    );
  },
});

export const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    sendError(
      res,
      'AI tutor rate limit reached. Please wait before sending more messages.',
      429,
      'RATE_LIMITED'
    );
  },
});
