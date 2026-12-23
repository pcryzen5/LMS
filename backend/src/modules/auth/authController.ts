import { Request, Response } from 'express';
import { z } from 'zod';
import { config } from '../../config/index.js';
import {
  sendPasswordResetEmail,
  sendVerificationEmail,
} from '../../integrations/email/index.js';
import { createAuditEvent } from '../../services/auditService.js';
import {
  generateRandomToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import {
  invalidateSessionCache,
  invalidateSessionsForUser,
} from '../../utils/requestCache.js';
import { sendSuccess } from '../../utils/response.js';

const registerSchema = z.object({
  email: z.string().email('Invalid email address').transform((e) => e.toLowerCase().trim()),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Za-z]/, 'Password must contain at least one letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  firstName: z.string().min(1, 'First name is required').trim(),
  lastName: z.string().min(1, 'Last name is required').trim(),
});

const loginSchema = z.object({
  email: z.string().email().transform((e) => e.toLowerCase().trim()),
  password: z.string().min(1, 'Password is required'),
});

const forgotPasswordSchema = z.object({
  email: z.string().email().transform((e) => e.toLowerCase().trim()),
});

const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Token is required'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Za-z]/, 'Password must contain at least one letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
});

const verifyEmailSchema = z.object({
  token: z.string().min(1, 'Verification token is required'),
});

const switchTenantSchema = z.object({
  tenantId: z.string().uuid('Invalid tenant ID format'),
});

function setSessionCookie(res: Response, token: string): void {
  res.cookie(config.SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: config.SESSION_MAX_AGE_MS,
    path: '/',
  });
}

export async function register(req: Request, res: Response): Promise<Response> {
  const data = registerSchema.parse(req.body);

  const existingUser = await prisma.user.findUnique({
    where: { email: data.email },
  });

  if (existingUser) {
    throw AppError.conflict('An account with this email already exists');
  }

  const passwordHash = await hashPassword(data.password);

  const user = await prisma.user.create({
    data: {
      email: data.email,
      passwordHash,
      firstName: data.firstName,
      lastName: data.lastName,
    },
  });

  // Create email verification token
  const rawVerificationToken = generateRandomToken(32);
  const tokenHash = hashToken(rawVerificationToken);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt,
    },
  });

  // Trigger verification email via provider
  await sendVerificationEmail(user.email, rawVerificationToken);

  // Create session
  const rawSessionToken = generateRandomToken(32);
  const sessionTokenHash = hashToken(rawSessionToken);
  const sessionExpiresAt = new Date(Date.now() + config.SESSION_MAX_AGE_MS);

  await prisma.session.create({
    data: {
      tokenHash: sessionTokenHash,
      userId: user.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      expiresAt: sessionExpiresAt,
    },
  });

  setSessionCookie(res, rawSessionToken);

  await createAuditEvent({
    userId: user.id,
    action: 'AUTH_REGISTER',
    entityType: 'User',
    entityId: user.id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(
    res,
    {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        isEmailVerified: user.isEmailVerified,
        isPlatformAdmin: user.isPlatformAdmin,
        mustChangePassword: user.mustChangePassword,
      },
      token: rawSessionToken,
      message: 'Account created successfully. Please check your email to verify your account.',
    },
    201
  );
}

export async function login(req: Request, res: Response): Promise<Response> {
  const data = loginSchema.parse(req.body);

  const user = await prisma.user.findUnique({
    where: { email: data.email },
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
  });

  if (!user) {
    throw AppError.badRequest('Invalid email or password');
  }

  if (!user.isActive) {
    throw AppError.forbidden('Your account has been deactivated. Please contact support.');
  }

  const isPasswordValid = await verifyPassword(data.password, user.passwordHash);
  if (!isPasswordValid) {
    await createAuditEvent({
      userId: user.id,
      action: 'AUTH_LOGIN_FAILED',
      entityType: 'User',
      entityId: user.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    throw AppError.badRequest('Invalid email or password');
  }

  // Determine initial active tenant (default to first active membership if available)
  const defaultTenantId = user.memberships[0]?.tenantId || null;

  // Create session
  const rawSessionToken = generateRandomToken(32);
  const sessionTokenHash = hashToken(rawSessionToken);
  const sessionExpiresAt = new Date(Date.now() + config.SESSION_MAX_AGE_MS);

  await prisma.session.create({
    data: {
      tokenHash: sessionTokenHash,
      userId: user.id,
      activeTenantId: defaultTenantId,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      expiresAt: sessionExpiresAt,
    },
  });

  setSessionCookie(res, rawSessionToken);

  await createAuditEvent({
    userId: user.id,
    tenantId: defaultTenantId,
    action: 'AUTH_LOGIN',
    entityType: 'User',
    entityId: user.id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  const activeMembership = defaultTenantId
    ? user.memberships.find((m) => m.tenantId === defaultTenantId)
    : undefined;
  const activeTenant = activeMembership
    ? {
        id: activeMembership.tenant.id,
        name: activeMembership.tenant.name,
        slug: activeMembership.tenant.slug,
        role: activeMembership.role,
        gradeId: activeMembership.gradeId,
        classNumber: activeMembership.classNumber,
        division: activeMembership.division,
        settings: activeMembership.tenant.settings ?? null,
      }
    : null;

  return sendSuccess(res, {
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      avatarUrl: user.avatarUrl,
      isEmailVerified: user.isEmailVerified,
      isPlatformAdmin: user.isPlatformAdmin,
      mustChangePassword: user.mustChangePassword,
    },
    activeTenantId: defaultTenantId,
    activeTenant,
    memberships: user.memberships.map((m) => ({
      tenantId: m.tenantId,
      tenantName: m.tenant.name,
      tenantSlug: m.tenant.slug,
      role: m.role,
      joinedAt: m.createdAt,
    })),
    token: rawSessionToken,
    message: 'Signed in successfully',
  });
}

export async function logout(req: Request, res: Response): Promise<Response> {
  if (req.sessionRecord) {
    invalidateSessionCache(req.sessionRecord.tokenHash);
    await prisma.session.delete({
      where: { id: req.sessionRecord.id },
    }).catch(() => null);

    await createAuditEvent({
      userId: req.user?.id,
      action: 'AUTH_LOGOUT',
      entityType: 'Session',
      entityId: req.sessionRecord.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  res.clearCookie(config.SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });

  return sendSuccess(res, { message: 'Logged out successfully' });
}

export async function getCurrentUser(req: Request, res: Response): Promise<Response> {
  if (!req.user || !req.sessionRecord) {
    throw AppError.unauthenticated();
  }

  // Reuse the single-query/cached session bundle loaded by sessionMiddleware
  // (avoids a duplicate DB round trip on every page load).
  const user = req.user;
  const memberships = req.prefetchedMemberships ?? [];

  let activeTenant = null;
  if (req.sessionRecord.activeTenantId) {
    const activeMembership = memberships.find(
      (m) => m.tenantId === req.sessionRecord?.activeTenantId
    );
    if (activeMembership) {
      activeTenant = {
        id: activeMembership.tenant.id,
        name: activeMembership.tenant.name,
        slug: activeMembership.tenant.slug,
        role: activeMembership.role,
        gradeId: activeMembership.gradeId,
        classNumber: activeMembership.classNumber,
        division: activeMembership.division,
        settings: activeMembership.tenant.settings ?? null,
      };
    }
  }

  return sendSuccess(res, {
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      avatarUrl: user.avatarUrl,
      isEmailVerified: user.isEmailVerified,
      isPlatformAdmin: user.isPlatformAdmin,
      mustChangePassword: user.mustChangePassword,
    },
    activeTenant,
    memberships: memberships.map((m) => ({
      tenantId: m.tenantId,
      tenantName: m.tenant.name,
      tenantSlug: m.tenant.slug,
      role: m.role,
      joinedAt: m.createdAt,
    })),
  });
}

export async function switchTenant(req: Request, res: Response): Promise<Response> {
  if (!req.user || !req.sessionRecord) {
    throw AppError.unauthenticated();
  }

  const { tenantId } = switchTenantSchema.parse(req.body);

  // Validate active membership
  const membership = await prisma.tenantMembership.findUnique({
    where: {
      tenantId_userId: {
        tenantId,
        userId: req.user.id,
      },
    },
    include: {
      tenant: {
        include: { settings: true },
      },
    },
  });

  if (!membership || !membership.isActive) {
    throw AppError.forbidden('You are not a member of this organization');
  }

  if (!membership.tenant.isActive) {
    throw AppError.forbidden('This organization is currently inactive');
  }

  await prisma.session.update({
    where: { id: req.sessionRecord.id },
    data: { activeTenantId: tenantId },
  });
  invalidateSessionCache(req.sessionRecord.tokenHash);

  await createAuditEvent({
    userId: req.user.id,
    tenantId,
    action: 'TENANT_SWITCHED',
    entityType: 'Tenant',
    entityId: tenantId,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, {
    activeTenant: {
      id: membership.tenant.id,
      name: membership.tenant.name,
      slug: membership.tenant.slug,
      role: membership.role,
      gradeId: membership.gradeId,
      classNumber: membership.classNumber,
      division: membership.division,
      settings: membership.tenant.settings ?? null,
    },
    message: `Switched active organization to ${membership.tenant.name}`,
  });
}

export async function verifyEmail(req: Request, res: Response): Promise<Response> {
  const { token } = verifyEmailSchema.parse(req.body);
  const tokenHash = hashToken(token);

  const verificationRecord = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!verificationRecord) {
    throw AppError.badRequest('Invalid or expired verification token');
  }

  if (verificationRecord.usedAt !== null) {
    throw AppError.badRequest('This verification link has already been used');
  }

  if (verificationRecord.expiresAt <= new Date()) {
    throw AppError.badRequest('This verification link has expired');
  }

  await prisma.$transaction([
    prisma.emailVerificationToken.update({
      where: { id: verificationRecord.id },
      data: { usedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: verificationRecord.userId },
      data: { isEmailVerified: true },
    }),
  ]);

  await createAuditEvent({
    userId: verificationRecord.userId,
    action: 'AUTH_EMAIL_VERIFIED',
    entityType: 'User',
    entityId: verificationRecord.userId,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, { message: 'Email verified successfully. You can now access all features.' });
}

export async function forgotPassword(req: Request, res: Response): Promise<Response> {
  const { email } = forgotPasswordSchema.parse(req.body);

  const user = await prisma.user.findUnique({
    where: { email },
  });

  // Security: Generic response regardless of whether account exists (prevents account enumeration)
  if (user && user.isActive) {
    const rawResetToken = generateRandomToken(32);
    const tokenHash = hashToken(rawResetToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    await sendPasswordResetEmail(user.email, rawResetToken);

    await createAuditEvent({
      userId: user.id,
      action: 'AUTH_PASSWORD_RESET_REQUESTED',
      entityType: 'User',
      entityId: user.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  return sendSuccess(res, {
    message: 'If an account exists with that email address, password reset instructions have been sent.',
  });
}

export async function resetPassword(req: Request, res: Response): Promise<Response> {
  const { token, password } = resetPasswordSchema.parse(req.body);
  const tokenHash = hashToken(token);

  const resetRecord = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
  });

  if (!resetRecord) {
    throw AppError.badRequest('Invalid or expired reset token');
  }

  if (resetRecord.usedAt !== null) {
    throw AppError.badRequest('This reset link has already been used');
  }

  if (resetRecord.expiresAt <= new Date()) {
    throw AppError.badRequest('This reset link has expired');
  }

  const newPasswordHash = await hashPassword(password);

  // Invalidate all existing sessions for this user upon password reset
  await prisma.$transaction([
    prisma.passwordResetToken.update({
      where: { id: resetRecord.id },
      data: { usedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: resetRecord.userId },
      data: { passwordHash: newPasswordHash },
    }),
    prisma.session.deleteMany({
      where: { userId: resetRecord.userId },
    }),
  ]);
  invalidateSessionsForUser(resetRecord.userId);

  await createAuditEvent({
    userId: resetRecord.userId,
    action: 'AUTH_PASSWORD_RESET_COMPLETED',
    entityType: 'User',
    entityId: resetRecord.userId,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, {
    message: 'Password reset successfully. You can now sign in with your new password.',
  });
}
