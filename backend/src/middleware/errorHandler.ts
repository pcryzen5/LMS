import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { config } from '../config/index.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { sendError } from '../utils/response.js';

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): Response {
  // 1. Handled AppError
  if (err instanceof AppError) {
    logger.warn(`AppError: ${err.message}`, {
      code: err.code,
      statusCode: err.statusCode,
      details: err.details,
    });
    return sendError(res, err.message, err.statusCode, err.code, err.details);
  }

  // 2. Zod Schema Validation Error
  if (err instanceof ZodError) {
    const formatted = err.issues.map((e) => ({
      field: e.path.join('.'),
      message: e.message,
    }));
    const summary = formatted.map((e) => e.message).join('; ');
    logger.warn('Request validation failed', { details: formatted });
    return sendError(res, summary || 'Validation failed', 400, 'VALIDATION_ERROR', formatted);
  }

  // 3. Prisma Known Request Errors
  if ('code' in err && typeof (err as { code: unknown }).code === 'string') {
    const prismaErr = err as { code: string; meta?: Record<string, unknown> };
    if (prismaErr.code === 'P2002') {
      const target = Array.isArray(prismaErr.meta?.target)
        ? (prismaErr.meta.target as string[]).join(', ')
        : 'unique constraint';
      logger.warn(`Unique constraint violation: ${target}`);
      return sendError(res, `A record with this ${target} already exists`, 409, 'CONFLICT');
    }
    if (prismaErr.code === 'P2025') {
      return sendError(res, 'Record not found', 404, 'NOT_FOUND');
    }
  }

  // 4. Unexpected / Unhandled Error
  logger.error('Unhandled internal server error', {
    message: err.message,
    stack: err.stack,
  });

  const message =
    config.NODE_ENV === 'production'
      ? 'An unexpected error occurred. Please try again later.'
      : err.message || 'Internal Server Error';

  return sendError(res, message, 500, 'INTERNAL_SERVER_ERROR');
}
