import { Request, Response } from 'express';
import { z } from 'zod';
import { createAuditEvent } from '../../services/auditService.js';
import { hashPassword, verifyPassword } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

const updateProfileSchema = z.object({
  firstName: z.string().min(1).trim().optional(),
  lastName: z.string().min(1).trim().optional(),
  avatarUrl: z.string().url().nullable().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Za-z]/, 'Password must contain at least one letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
});

export async function updateProfile(req: Request, res: Response): Promise<Response> {
  if (!req.user) {
    throw AppError.unauthenticated();
  }

  const data = updateProfileSchema.parse(req.body);

  const updatedUser = await prisma.user.update({
    where: { id: req.user.id },
    data: {
      ...(data.firstName ? { firstName: data.firstName } : {}),
      ...(data.lastName ? { lastName: data.lastName } : {}),
      ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
    },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      avatarUrl: true,
      isEmailVerified: true,
      isPlatformAdmin: true,
    },
  });

  await createAuditEvent({
    userId: req.user.id,
    action: 'USER_PROFILE_UPDATED',
    entityType: 'User',
    entityId: req.user.id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, { user: updatedUser, message: 'Profile updated successfully' });
}

export async function changePassword(req: Request, res: Response): Promise<Response> {
  if (!req.user) {
    throw AppError.unauthenticated();
  }

  const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);

  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
  });

  if (!user) {
    throw AppError.unauthenticated();
  }

  const isValid = await verifyPassword(currentPassword, user.passwordHash);
  if (!isValid) {
    throw AppError.badRequest('Current password is incorrect');
  }

  const newHash = await hashPassword(newPassword);

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: newHash },
  });

  await createAuditEvent({
    userId: user.id,
    action: 'USER_PASSWORD_CHANGED',
    entityType: 'User',
    entityId: user.id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  return sendSuccess(res, { message: 'Password changed successfully' });
}
