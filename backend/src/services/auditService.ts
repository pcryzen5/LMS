import { Prisma } from '@prisma/client';
import { logger } from '../utils/logger.js';
import { prisma } from '../utils/prisma.js';

export interface CreateAuditOptions {
  tenantId?: string | null;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export async function createAuditEvent(options: CreateAuditOptions): Promise<void> {
  try {
    await prisma.auditEvent.create({
      data: {
        tenantId: options.tenantId || null,
        userId: options.userId || null,
        action: options.action,
        entityType: options.entityType,
        entityId: options.entityId || null,
        metadata: options.metadata || undefined,
        ipAddress: options.ipAddress || null,
        userAgent: options.userAgent || null,
      },
    });
  } catch (error) {
    logger.error('Failed to persist audit event', {
      action: options.action,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
