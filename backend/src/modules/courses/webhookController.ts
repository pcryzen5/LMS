// Cloudflare Stream webhook controller
// Handles video processing events and updates VideoAsset records.

import { Request, Response } from 'express';
import { prisma } from '../../utils/prisma.js';
import { getStreamProvider } from '../../integrations/cloudflare/streamProvider.js';
import { sendSuccess } from '../../utils/response.js';
import { AppError } from '../../utils/errors.js';

/**
 * Determine a numeric rank for status to enforce monotonic progression.
 * Lower numbers = earlier stage.
 */
const statusRank: Record<string, number> = {
  PENDING_UPLOAD: 1,
  PROCESSING: 2,
  READY: 3,
  ERROR: 4, // error is considered terminal; we only allow it if not already READY.
};

export async function handleCloudflareWebhook(req: Request, res: Response): Promise<Response> {
  const rawBodyBuffer = (req as any).rawBody as Buffer; // populated by raw-body middleware (see app.ts)
  const rawBody = rawBodyBuffer.toString('utf8');
  const signature = (req.headers['webhook-signature'] || req.headers['cloudflare-webhook-signature']) as string | undefined;

  const provider = getStreamProvider();
  if (!provider.verifyWebhookSignature(rawBody, signature ?? '')) {
    throw AppError.forbidden('Invalid webhook signature');
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch (e) {
    throw AppError.badRequest('Malformed webhook payload');
  }

  // Expected shape: { result: [{ uid: string, status: { state, pctComplete?, errorReasonCode?, errReasonCode?, errorReasonText? }, readyToStream?, playback?, thumbnail?, ... }] }
  const events = payload.result as Array<any> ?? [];

  for (const ev of events) {
    const uid: string = ev.uid;
    if (!uid) continue; // skip malformed entries
    const asset = await prisma.videoAsset.findUnique({ where: { cloudflareUid: uid } });
    if (!asset) continue; // unknown asset, ignore

    // Extract provider fields
    const state = ev.status?.state ?? ev.state;
    const pctStr = ev.status?.pctComplete ?? ev.pctComplete;
    const pct = typeof pctStr === 'string' ? parseFloat(pctStr) : Number(pctStr) || 0;
    const readyToStream = !!ev.readyToStream;
    const playbackUrl = ev.result?.playback?.hls ?? ev.playback?.hls ?? asset.playbackUrl;
    const thumbnailUrl = ev.result?.thumbnail ?? ev.thumbnail ?? asset.thumbnailUrl;

    // Normalise error code – vendor may use errorReasonCode or errReasonCode
    // const errorCode = ev.status?.errorReasonCode ?? ev.status?.errReasonCode;
    const errorMessage = ev.status?.errorReasonText ?? ev.status?.errReasonText ?? ev.result?.error?.message;

    // Determine the new status according to full‑readiness policy
    let newStatus: string | undefined;
    if (state === 'ready' && readyToStream && pct >= 100) {
      newStatus = 'READY';
    } else if (state === 'error') {
      newStatus = 'ERROR';
    } else if (state === 'processing' || state === 'inprogress') {
      newStatus = 'PROCESSING';
    } else if (state === 'pendingupload') {
      newStatus = 'PENDING_UPLOAD';
    }

    if (!newStatus) continue; // unrecognised state, ignore

    // Idempotent / monotonic update: only apply if rank is higher or if we have richer data (e.g., URLs) for the same rank.
    const currentRank = statusRank[asset.status] ?? 0;
    const newRank = statusRank[newStatus] ?? 0;
    const shouldUpdate =
      newRank > currentRank ||
      (newRank === currentRank && (
        (newStatus === 'READY' && (!asset.playbackUrl || !asset.thumbnailUrl))
      ));

    if (!shouldUpdate) {
      // Duplicate or out‑of‑order event – ignore but log for audit.
      // logger.debug('Webhook event ignored (no state change)', { uid, current: asset.status, incoming: newStatus });
      continue;
    }

    const update: any = { status: newStatus };
    if (newStatus === 'READY') {
      update.isReadyToStream = true;
      update.playbackUrl = playbackUrl;
      update.thumbnailUrl = thumbnailUrl;
    }
    if (newStatus === 'ERROR') {
      update.errorMessage = errorMessage ?? 'Processing error';
    }

    await prisma.videoAsset.update({ where: { id: asset.id }, data: update });
  }

  // Respond with 200 OK to acknowledge receipt
  return sendSuccess(res, { received: true });
}
