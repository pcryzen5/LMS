import type { SealedLiveQuery } from '@neon/realtime/server';
import { config } from '../../config/index.js';

export interface LiveNotificationRow {
  id: string;
  tenantId: string;
  userId: string;
  type: string;
  channel: string;
  title: string;
  message: string;
  linkUrl: string | null;
  dedupeKey: string | null;
  isRead: boolean;
  readAt: Date | string | null;
  emailDeliveryStatus: string;
  emailError: string | null;
  createdAt: Date | string;
}

type RealtimeServerInstance = Awaited<ReturnType<typeof createRealtimeServer>>;

let realtimeServerPromise: Promise<RealtimeServerInstance> | null = null;

function resolveDatabaseName(): string {
  try {
    const parsed = new URL(config.DATABASE_URL);
    const name = parsed.pathname.replace(/^\//, '').trim();
    return name || 'neondb';
  } catch {
    return 'neondb';
  }
}

export function isNeonRealtimeConfigured(): boolean {
  return Boolean(config.NEON_REALTIME_URL && config.NEON_REALTIME_SECRET);
}

async function createRealtimeServer() {
  const { createRealtime } = await import('@neon/realtime/server');
  return createRealtime({
    secret: config.NEON_REALTIME_SECRET!,
    db: resolveDatabaseName(),
    debugMode: config.NODE_ENV === 'development',
  });
}

async function getRealtimeServer(): Promise<RealtimeServerInstance> {
  if (!realtimeServerPromise) {
    realtimeServerPromise = createRealtimeServer();
  }
  return realtimeServerPromise;
}

/**
 * Seals a deterministic, tenant-and-membership-authorized live query over `notifications`.
 * Joining `tenant_memberships` ensures revoked members lose live access immediately.
 */
export async function sealMyNotificationsQuery(
  tenantId: string,
  userId: string
): Promise<SealedLiveQuery<LiveNotificationRow>> {
  const [{ rawSql }, server] = await Promise.all([
    import('@neon/realtime/server'),
    getRealtimeServer(),
  ]);

  const query = rawSql<LiveNotificationRow>(
    `SELECT n."id", n."tenantId", n."userId", n."type", n."channel", n."title", n."message", n."linkUrl", n."dedupeKey", n."isRead", n."readAt", n."emailDeliveryStatus", n."emailError", n."createdAt" FROM "notifications" n INNER JOIN "tenant_memberships" m ON m."tenantId" = n."tenantId" AND m."userId" = n."userId" AND m."isActive" = true WHERE n."tenantId" = $1 AND n."userId" = $2 ORDER BY n."createdAt" DESC LIMIT 50`,
    [tenantId, userId]
  );

  return server.seal({ query });
}
