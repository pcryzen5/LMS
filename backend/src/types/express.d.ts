import { Tenant, TenantMembership, TenantRole, TenantSettings, User } from '@prisma/client';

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
      prefetchedMemberships?: Array<
        TenantMembership & { tenant: Tenant & { settings?: TenantSettings | null } }
      >;
      tenantId?: string;
      membership?: TenantMembership;
      tenantRole?: TenantRole;
    }
  }
}
