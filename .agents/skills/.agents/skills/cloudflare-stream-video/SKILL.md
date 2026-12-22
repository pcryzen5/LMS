---
name: cloudflare-stream-video
description: Implements Cloudflare Stream video uploads, PostgreSQL video metadata, processing webhooks, signed playback authorization, and lesson-player integration for the learning-platform SaaS.
---

# Cloudflare Stream Video Skill

## Use this skill when
Implementing video uploads, media libraries, Cloudflare Stream API calls, Stream webhooks, signed playback, video status reconciliation, captions, or course-player behavior.

## Authority boundaries
- Cloudflare Stream is responsible for storing, encoding/transcoding, and delivering the actual video media.
- PostgreSQL is authoritative for application metadata, tenant ownership, course/lesson relationships, upload workflow records, access policy, and learning progress.
- Express is responsible for authorization, credential issuance, metadata APIs, webhook verification, and reconciliation.
- The browser uploads directly to Cloudflare using an authorized upload URL and plays from Cloudflare's delivery infrastructure.
- Do not route full video uploads or video playback through the Express server. Do not store video bytes in PostgreSQL or in the frontend's static public directory.

## Documentation-first rule
Before implementing provider-specific requests, inspect the current official documentation and confirm endpoint paths, HTTP methods, auth headers, payload shapes, TUS requirements, webhook signature verification, player URLs, token behavior, and limits. Use these references as starting points:
- https://developers.cloudflare.com/stream/
- https://developers.cloudflare.com/stream/uploading-videos/direct-creator-uploads/
- https://developers.cloudflare.com/stream/uploading-videos/resumable-uploads/
- https://developers.cloudflare.com/stream/manage-video-library/using-webhooks/
- https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/
- https://developers.cloudflare.com/stream/viewing-videos/using-the-stream-player/
Do not invent endpoint names, request fields, response fields, quotas, or SDK methods.

## Upload workflow
1. Authenticate the user and verify tenant/course/media permission.
2. Validate metadata, allowed file types, size/duration policy, quotas, and idempotency needs.
3. Create a pending application metadata record or operation.
4. Request an authorized upload URL from Cloudflare from the backend.
5. Return only necessary non-secret upload details to the authorized browser.
6. Upload directly from the browser to Cloudflare.
7. Treat upload completion and video processing readiness as separate states.
8. Update state from verified provider events and/or controlled reconciliation.
9. Enable playback only when provider readiness and application publication/access rules permit it.

Use Cloudflare's currently documented upload method and file-size/connectivity guidance. Use TUS resumable uploads for cases required by current Stream documentation, including large files, and prefer resumability for unreliable connections. Do not hard-code stale provider limits; make application quotas configurable.

## Metadata and lifecycle
Keep an internal asset ID, tenant ID, Cloudflare UID, lesson/course links, uploader, title, MIME type, size/duration when known, upload status, provider processing status, readiness, poster/caption metadata, and timestamps as needed. Cloudflare UID must not serve as authorization by itself.

Use explicit lifecycle states such as pending upload, uploading, processing, ready, error, deleting, and deleted. Define allowed transitions and reconcile uncertain states. Do not store expiring playback tokens as permanent metadata.

## Webhooks
- Follow Cloudflare's current exact signature algorithm and raw-body requirements.
- Verify signature and timestamp/replay protections where documented.
- Use constant-time signature comparison where appropriate.
- Reject invalid signatures and avoid logging secrets or full sensitive payloads.
- Process duplicate deliveries idempotently.
- Ensure the referenced UID maps to an authorized existing asset before changing application state.
- Do not assume one webhook subscription per tenant; verify current account-level subscription constraints.
- Add a bounded reconciliation mechanism for missed events.

## Playback security
- Private content requires the configured supported signed-playback approach.
- Generate playback credentials on the backend only after checking user identity, tenant membership, enrollment/subscription entitlement, lesson access, publication state, and video readiness.
- Keep signing keys and API tokens on the backend only.
- Set a short, documented token lifetime appropriate to playback needs.
- Re-check access before issuing a new token; do not issue based only on a known video UID.
- Avoid proxying or caching HLS/DASH manifests in the application.
- Do not claim DRM or complete prevention of recording unless explicitly implemented and supported.

## Failure handling and tests
Handle upload expiration, browser disconnect, provider outage, duplicate webhooks, delayed processing, invalid signatures, deleted media, and unauthorized playback. Use timeouts and bounded retry/backoff behavior.

Test signature rejection, duplicate events, tenant isolation, upload authorization, unready-video denial, signed playback authorization, and provider failure paths. Use mocks for development when real credentials are unavailable, but label mocks honestly and never report provider connectivity as tested when it was not.
