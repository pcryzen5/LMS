export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'MEDIA_NOT_AVAILABLE'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'BAD_REQUEST'
  | 'CODE_EXECUTION_DISABLED'
  | 'AI_PROVIDER_UNCONFIGURED'
  | 'NEON_FUNCTION_UNCONFIGURED'
  | 'REALTIME_UNCONFIGURED'
  | 'SERVICE_UNAVAILABLE'
  | 'SUBSCRIPTION_READ_ONLY'
  | 'ENTITLEMENT_LIMIT_REACHED'
  | 'FEATURE_NOT_ENTITLED'
  | 'QUOTA_EXCEEDED'
  | 'BILLING_PROVIDER_UNCONFIGURED'
  | 'INVALID_WEBHOOK_SIGNATURE'
  | 'INTERNAL_SERVER_ERROR';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: unknown;

  constructor(message: string, statusCode: number, code: ErrorCode, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static badRequest(message: string, details?: unknown): AppError {
    return new AppError(message, 400, 'BAD_REQUEST', details);
  }

  static validation(message: string, details?: unknown): AppError {
    return new AppError(message, 400, 'VALIDATION_ERROR', details);
  }

  static unauthenticated(message = 'Authentication required'): AppError {
    return new AppError(message, 401, 'UNAUTHENTICATED');
  }

  static forbidden(message = 'Access denied'): AppError {
    return new AppError(message, 403, 'FORBIDDEN');
  }

  static notFound(message = 'Resource not found'): AppError {
    return new AppError(message, 404, 'NOT_FOUND');
  }

  static conflict(message: string): AppError {
    return new AppError(message, 409, 'CONFLICT');
  }

  static rateLimited(message = 'Too many requests, please try again later'): AppError {
    return new AppError(message, 429, 'RATE_LIMITED');
  }

  /** 402: subscription state does not permit this write (read-only / expired / none). */
  static subscriptionReadOnly(message: string, details?: unknown): AppError {
    return new AppError(message, 402, 'SUBSCRIPTION_READ_ONLY', details);
  }

  /** 403: the plan's numeric limit has been reached. */
  static limitReached(message: string, details?: unknown): AppError {
    return new AppError(message, 403, 'ENTITLEMENT_LIMIT_REACHED', details);
  }

  /** 403: the plan does not include this feature. */
  static featureNotEntitled(message: string, details?: unknown): AppError {
    return new AppError(message, 403, 'FEATURE_NOT_ENTITLED', details);
  }

  /** 429: a rate-style plan quota (e.g. uploads per day) is exhausted. */
  static quotaExceeded(message: string, details?: unknown): AppError {
    return new AppError(message, 429, 'QUOTA_EXCEEDED', details);
  }

  static internal(message = 'An unexpected internal error occurred'): AppError {
    return new AppError(message, 500, 'INTERNAL_SERVER_ERROR');
  }

  static serviceUnavailable(
    message: string,
    code: ErrorCode = 'SERVICE_UNAVAILABLE',
    details?: unknown
  ): AppError {
    return new AppError(message, 503, code, details);
  }
}
