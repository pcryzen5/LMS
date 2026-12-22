import { createRealtimeClient, type RealtimeClient, type SealedLiveQuery } from '@neon/realtime/client';
import { NotificationRecord } from '../types';

const realtimeUrl = import.meta.env.VITE_NEON_REALTIME_URL?.trim();

// One shared RealtimeClient for the app; null until VITE_NEON_REALTIME_URL is configured via `neon deploy`.
export const realtimeClient: RealtimeClient | null = realtimeUrl
  ? createRealtimeClient({
      url: realtimeUrl,
      logLevel: import.meta.env.DEV ? 'warn' : 'error',
    })
  : null;

export type SealedNotificationsQuery = SealedLiveQuery<NotificationRecord>;
