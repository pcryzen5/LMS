// Vitest tests for Cloudflare Stream webhook controller
import { Request, Response } from 'express';
import { handleCloudflareWebhook } from '../webhookController.js';
import { getStreamProvider } from '../../../integrations/cloudflare/streamProvider.js';
import { prisma } from '../../../utils/prisma.js';

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Helper to create a mock Express response
const mockResponse = (): Response => {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res as Response;
};

vi.mock('../../../utils/prisma.js', () => ({
  prisma: {
    videoAsset: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock('../../../integrations/cloudflare/streamProvider.js', () => ({
  getStreamProvider: vi.fn(),
}));

describe('handleCloudflareWebhook', () => {
  const mockProvider = {
    verifyWebhookSignature: vi.fn().mockReturnValue(true),
  };

  beforeEach(() => {
    (getStreamProvider as any).mockReturnValue(mockProvider);
    vi.clearAllMocks();
  });

  it('processes a ready event with full readiness', async () => {
    const rawBody = JSON.stringify({
      result: [
        {
          uid: 'vid123',
          status: { state: 'ready', pctComplete: '100' },
          readyToStream: true,
          result: { playback: { hls: 'https://hls.example/vid123.m3u8' }, thumbnail: 'https://thumb.example/vid123.jpg' },
        },
      ],
    });
    const req = { rawBody, headers: { 'cloudflare-webhook-signature': 'time=123456,sig1=abcdef' } } as unknown as Request;
    const res = mockResponse();

    (prisma.videoAsset.findUnique as any).mockResolvedValue({
      id: 1,
      status: 'PROCESSING',
      playbackUrl: null,
      thumbnailUrl: null,
    });
    (prisma.videoAsset.update as any).mockResolvedValue({});

    await handleCloudflareWebhook(req, res);

    expect(mockProvider.verifyWebhookSignature).toHaveBeenCalledWith(rawBody, 'time=123456,sig1=abcdef');
    expect(prisma.videoAsset.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: {
        status: 'READY',
        isReadyToStream: true,
        playbackUrl: 'https://hls.example/vid123.m3u8',
        thumbnailUrl: 'https://thumb.example/vid123.jpg',
      },
    });
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: { received: true },
    });
  });

  it('ignores duplicate ready events (idempotent)', async () => {
    const rawBody = JSON.stringify({
      result: [
        {
          uid: 'vid123',
          status: { state: 'ready', pctComplete: '100' },
          readyToStream: true,
          result: { playback: { hls: 'https://hls.example/vid123.m3u8' }, thumbnail: 'https://thumb.example/vid123.jpg' },
        },
      ],
    });
    const req = { rawBody, headers: { 'cloudflare-webhook-signature': 'time=123456,sig1=abcdef' } } as unknown as Request;
    const res = mockResponse();

    // Asset already in READY state
    (prisma.videoAsset.findUnique as any).mockResolvedValue({
      id: 1,
      status: 'READY',
      playbackUrl: 'https://hls.example/vid123.m3u8',
      thumbnailUrl: 'https://thumb.example/vid123.jpg',
    });
    await handleCloudflareWebhook(req, res);
    expect(prisma.videoAsset.update).not.toHaveBeenCalled();
  });

  it('does not downgrade from READY to PROCESSING', async () => {
    const rawBody = JSON.stringify({
      result: [
        {
          uid: 'vid123',
          status: { state: 'processing' },
        },
      ],
    });
    const req = { rawBody, headers: { 'cloudflare-webhook-signature': 'time=123456,sig1=abcdef' } } as unknown as Request;
    const res = mockResponse();

    (prisma.videoAsset.findUnique as any).mockResolvedValue({
      id: 1,
      status: 'READY',
    });
    await handleCloudflareWebhook(req, res);
    expect(prisma.videoAsset.update).not.toHaveBeenCalled();
  });

  it('handles an error event and stores error details', async () => {
    const rawBody = JSON.stringify({
      result: [
        {
          uid: 'vid123',
          status: { state: 'error', errorReasonCode: 'ERR_DURATION', errorReasonText: 'Invalid duration' },
        },
      ],
    });
    const req = { rawBody, headers: { 'cloudflare-webhook-signature': 'time=123456,sig1=abcdef' } } as unknown as Request;
    const res = mockResponse();

    (prisma.videoAsset.findUnique as any).mockResolvedValue({
      id: 1,
      status: 'PROCESSING',
    });
    (prisma.videoAsset.update as any).mockResolvedValue({});

    await handleCloudflareWebhook(req, res);
    expect(prisma.videoAsset.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: {
        status: 'ERROR',
        errorMessage: 'Invalid duration',
      },
    });
  });
});
