import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors.js';

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user || !req.sessionRecord) {
    return next(AppError.unauthenticated('You must be signed in to access this resource'));
  }
  next();
}

export function requirePlatformAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user || !req.sessionRecord) {
    return next(AppError.unauthenticated('You must be signed in to access this resource'));
  }
  if (!req.user.isPlatformAdmin) {
    return next(AppError.forbidden('Platform administrator privileges required'));
  }
  next();
}

export function requireVerifiedEmail(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    return next(AppError.unauthenticated());
  }
  if (!req.user.isEmailVerified) {
    return next(AppError.forbidden('Please verify your email address to continue'));
  }
  next();
}
