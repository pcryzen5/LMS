// Cloudflare Stream Provider with shared webhook signature verification helper
import crypto from 'crypto';
// Using global fetch API available in Node.js 18+
import { logger } from '../../utils/logger.js';

interface CreateDirectUploadParams {
  creatorTenantId: string;
  expirySeconds?: number;
  maxDurationSeconds?: number;
  metadata?: Record<string, string>;
}

interface DirectUploadResult {
  uploadUrl: string;
  uid: string;
}

interface VideoDetailsResult {
  uid: string;
  readyToStream: boolean;
  status: { state: string; pctComplete?: string | number };
  duration?: number;
  thumbnail?: string;
  playback?: { h5?: string; dash?: string; hls?: string };
  meta?: Record<string, string>;
}

interface PlaybackTokenParams {
  videoUid: string;
  tenantId: string;
  userId: string;
  expiresInSeconds?: number;
}

export interface VideoStreamProvider {
  name: string;
  isLiveConfigured(): boolean;
  createDirectUpload(params: CreateDirectUploadParams): Promise<DirectUploadResult>;
  getVideoDetails(uid: string): Promise<VideoDetailsResult>;
  generatePlaybackToken(params: PlaybackTokenParams): Promise<string>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean;
  deleteVideo(uid: string): Promise<boolean>;
}

/**
 * Verify Cloudflare webhook signature.
 * Returns false if secret or header missing/malformed, or timestamp outside window.
 */
export function verifyCloudflareWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret?: string,
): boolean {
  if (!secret) {
    logger.warn('Cloudflare webhook secret not configured');
    return false;
  }
  if (!signatureHeader) {
    logger.warn('Missing Cloudflare webhook signature header');
    return false;
  }
  try {
    const parts = signatureHeader.split(',').map(p => p.trim());
    const timePart = parts.find(p => p.startsWith('time='));
    const sigPart = parts.find(p => p.startsWith('sig1='));
    if (!timePart || !sigPart) {
      logger.warn('Malformed Cloudflare webhook signature header');
      return false;
    }
    const timestamp = parseInt(timePart.slice(5), 10);
    const receivedSig = sigPart.slice(5);
    if (Number.isNaN(timestamp) || !/^[a-f0-9]{64}$/i.test(receivedSig)) {
      logger.warn('Invalid timestamp or signature format');
      return false;
    }
    const now = Math.floor(Date.now() / 1000);
    const ttl = Number(process.env.CLOUDFLARE_WEBHOOK_TTL_SECONDS) || 300;
    const maxSkew = Number(process.env.CLOUDFLARE_WEBHOOK_MAX_SKEW_SECONDS) || 60;
    if (timestamp < now - ttl || timestamp > now + maxSkew) {
      logger.warn('Cloudflare webhook timestamp outside allowed window', { timestamp, now });
      return false;
    }
    const hmac = crypto.createHmac('sha256', secret);
    hmac.update(`${timestamp}.${rawBody}`);
    const expectedSig = hmac.digest('hex');
    const expectedBuf = Buffer.from(expectedSig, 'hex');
    const receivedBuf = Buffer.from(receivedSig, 'hex');
    if (expectedBuf.length !== receivedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuf, receivedBuf);
  } catch {
    return false;
  }
}

export class MockStreamProvider implements VideoStreamProvider {
  public readonly name = 'mock-stream-provider';
  private webhookSecret?: string = process.env.CLOUDFLARE_STREAM_WEBHOOK_SECRET;

  isLiveConfigured(): boolean {
    return false;
  }

  async createDirectUpload(params: CreateDirectUploadParams): Promise<DirectUploadResult> {
    const mockUid = `mock_stream_${crypto.randomBytes(12).toString('hex')}`;
    logger.info(`[MOCK STREAM PROVIDER] Created direct upload for tenant ${params.creatorTenantId}`, { mockUid });
    return { uploadUrl: `https://mock.upload.cloudflarestream.com/${mockUid}`, uid: mockUid };
  }

  async getVideoDetails(uid: string): Promise<VideoDetailsResult> {
    logger.info(`[MOCK STREAM PROVIDER] Checking video details for ${uid}`);
    return {
      uid,
      readyToStream: true,
      status: { state: 'ready', pctComplete: '100' },
      duration: 360,
      thumbnail: 'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=600&q=80',
      playback: {
        hls: `https://customer-mock.cloudflarestream.com/${uid}/manifest/video.m3u8`,
        dash: `https://customer-mock.cloudflarestream.com/${uid}/manifest/video.mpd`,
      },
    };
  }

  async generatePlaybackToken(params: PlaybackTokenParams): Promise<string> {
    const payload = {
      sub: params.videoUid,
      kid: 'mock-key-id',
      tenantId: params.tenantId,
      userId: params.userId,
      exp: Math.floor(Date.now() / 1000) + (params.expiresInSeconds || 3600),
    };
    const token = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `mock_token.${token}.sig`;
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
    return verifyCloudflareWebhookSignature(rawBody, signatureHeader, this.webhookSecret);
  }

  async deleteVideo(uid: string): Promise<boolean> {
    logger.info(`[MOCK STREAM PROVIDER] Deleted video asset ${uid}`);
    return true;
  }
}

export class CloudflareStreamProvider implements VideoStreamProvider {
  public readonly name = 'cloudflare-stream';
  private accountId: string;
  private apiToken: string;
  private webhookSecret?: string;

  constructor() {
    this.accountId = process.env.CLOUDFLARE_ACCOUNT_ID || '';
    this.apiToken = process.env.CLOUDFLARE_STREAM_API_TOKEN || '';
    this.webhookSecret = process.env.CLOUDFLARE_STREAM_WEBHOOK_SECRET;
  }

  isLiveConfigured(): boolean {
    return Boolean(this.accountId && this.apiToken);
  }

  async createDirectUpload(params: CreateDirectUploadParams): Promise<DirectUploadResult> {
    const url = `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/stream/direct_upload`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        maxDurationSeconds: params.maxDurationSeconds || 3600,
        expiry: new Date(Date.now() + (params.expirySeconds || 1800) * 1000).toISOString(),
        creator: params.creatorTenantId,
        meta: params.metadata,
      }),
    });
    if (!response.ok) {
      const errText = await response.text();
      logger.error('Cloudflare direct upload request failed', { status: response.status, errText });
      throw new Error(`Cloudflare Stream API error: ${response.statusText}`);
    }
    const data = (await response.json()) as { result: { uploadURL: string; uid: string }; success: boolean };
    return { uploadUrl: data.result.uploadURL, uid: data.result.uid };
  }

  async getVideoDetails(uid: string): Promise<VideoDetailsResult> {
    const url = `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/stream/${uid}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${this.apiToken}` } });
    if (!response.ok) {
      throw new Error(`Cloudflare Stream get video error: ${response.statusText}`);
    }
    const data = (await response.json()) as {
      result: {
        uid: string;
        readyToStream: boolean;
        status: { state: 'inprogress' | 'ready' | 'error' | 'pendingupload' };
        duration?: number;
        thumbnail?: string;
        playback?: { hls?: string; dash?: string };
        meta?: Record<string, string>;
      };
    };
    return {
      uid: data.result.uid,
      readyToStream: data.result.readyToStream,
      status: data.result.status,
      duration: data.result.duration,
      thumbnail: data.result.thumbnail,
      playback: data.result.playback,
      meta: data.result.meta,
    };
  }

  async generatePlaybackToken(params: PlaybackTokenParams): Promise<string> {
    const url = `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/stream/${params.videoUid}/token`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ exp: Math.floor(Date.now() / 1000) + (params.expiresInSeconds || 3600) }),
    });
    if (!response.ok) {
      throw new Error(`Cloudflare Stream token error: ${response.statusText}`);
    }
    const data = (await response.json()) as { result: { token: string } };
    return data.result.token;
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
    return verifyCloudflareWebhookSignature(rawBody, signatureHeader, this.webhookSecret);
  }

  async deleteVideo(uid: string): Promise<boolean> {
    const url = `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/stream/${uid}`;
    const response = await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${this.apiToken}` } });
    return response.ok;
  }
}

let activeStreamProvider: VideoStreamProvider;
const liveProvider = new CloudflareStreamProvider();
if (liveProvider.isLiveConfigured()) {
  activeStreamProvider = liveProvider;
  logger.info('Cloudflare Stream live provider configured.');
} else {
  activeStreamProvider = new MockStreamProvider();
  logger.info('Cloudflare Stream credentials not detected — using MockStreamProvider adapter.');
}

export function getStreamProvider(): VideoStreamProvider {
  return activeStreamProvider;
}

export function setStreamProvider(provider: VideoStreamProvider): void {
  activeStreamProvider = provider;
}
