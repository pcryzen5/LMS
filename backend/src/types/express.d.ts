import { Tenant, TenantMembership, TenantRole, User } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      user?: User;
      sessionRecord?: {
        id: string;
        tokenHash: string;
        userId: string;
        activeTenantId: string | null;
        expiresAt: Date;
      };
      prefetchedMemberships?: Array<TenantMembership & { tenant: Tenant }>;
      tenantId?: string;
      membership?: TenantMembership;
      tenantRole?: TenantRole;
    }
  }
}
