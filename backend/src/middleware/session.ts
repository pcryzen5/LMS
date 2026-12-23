import { NextFunction, Request, Response } from 'express';
import { config } from '../config/index.js';
import { hashToken } from '../utils/crypto.js';
import { prisma } from '../utils/prisma.js';
import {
  getCachedSession,
  invalidateSessionCache,
} from '../utils/requestCache.js';

export async function sessionMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    let token: string | undefined;

    // 1. Read token from HttpOnly cookie
    if (req.cookies && req.cookies[config.SESSION_COOKIE_NAME]) {
      token = req.cookies[config.SESSION_COOKIE_NAME];
    }

    // 2. Fallback to Authorization: Bearer header for programmatic API testing
    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.substring(7).trim();
    }

    if (!token) {
      return next();
    }

    const tokenHash = hashToken(token);

    // Single round-trip (plus 10s bounded cache & single-flight dedupe):
    // fetches session + user + active memberships + tenants together so tenancy middleware
    // does not issue a second remote DB query on every request.
    const session = await getCachedSession(tokenHash, async () => {
      const row = await prisma.session.findUnique({
        where: { tokenHash },
        include: {
          user: {
            include: {
              memberships: {
                where: { isActive: true },
                include: {
                  tenant: {
                    include: { settings: true },
                  },
                },
              },
            },
          },
        },
      });
      if (!row) return null;
      const { memberships, ...userFields } = row.user;
      return {
        id: row.id,
        tokenHash: row.tokenHash,
        userId: row.userId,
        activeTenantId: row.activeTenantId,
        expiresAt: row.expiresAt,
        user: userFields,
        memberships,
      };
    });

    if (!session) {
      res.clearCookie(config.SESSION_COOKIE_NAME);
      return next();
    }

    // Always verify expiration & active status on every request (even on cache hit)
    if (session.expiresAt <= new Date()) {
      invalidateSessionCache(tokenHash);
      await prisma.session.delete({ where: { id: session.id } }).catch(() => null);
      res.clearCookie(config.SESSION_COOKIE_NAME);
      return next();
    }

    if (!session.user.isActive) {
      invalidateSessionCache(tokenHash);
      await prisma.session.delete({ where: { id: session.id } }).catch(() => null);
      res.clearCookie(config.SESSION_COOKIE_NAME);
      return next();
    }

    req.user = session.user;
    req.sessionRecord = {
      id: session.id,
      tokenHash: session.tokenHash,
      userId: session.userId,
      activeTenantId: session.activeTenantId,
      expiresAt: session.expiresAt,
    };
    req.prefetchedMemberships = session.memberships;

    next();
  } catch (error) {
    next(error);
  }
}
