# Billing Integration & Entitlement Architecture

This document describes LearnSphere's Phase 6 provider-neutral SaaS billing, subscription lifecycle, entitlement enforcement, and webhook verification model.

> **Important Truthfulness Notice:** No commercial payment gateway (such as Stripe, Razorpay, Paddle, or Chargebee) has been selected or configured yet. No vendor pricing, tax rules, or live checkout flows are invented in this repository. Online checkout intentionally returns `503 BILLING_PROVIDER_UNCONFIGURED`.

---

## 1. Provider-Neutral Adapter Boundary

All external billing operations are isolated behind `BillingProvider` in [billingProvider.ts](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/backend/src/integrations/billing/billingProvider.ts):

- **`UnconfiguredBillingProvider` (`BILLING_PROVIDER=unconfigured`, default):**
  - Reports `isLiveGateway: false` and `checkoutAvailable: false`.
  - Rejects `POST /api/v1/billing/checkout` and `POST /api/v1/webhooks/billing` with `503 BILLING_PROVIDER_UNCONFIGURED`.
  - Plans and subscriptions are managed manually by Platform Administrators via `/api/v1/platform/*` or database seed scripts.
- **`MockBillingAdapter` (`BILLING_PROVIDER=mock`, local development & automated tests only):**
  - Explicitly refused at startup if `NODE_ENV=production`.
  - Requires `BILLING_MOCK_WEBHOOK_SECRET` (minimum 16 characters).
  - Still reports `isLiveGateway: false` and rejects checkout (`503 BILLING_PROVIDER_UNCONFIGURED`), never simulating fake card capture.
  - Verifies signed test webhook payloads over the raw request body so automated tests validate signature verification, replay protection, idempotency, and out-of-order event handling against real PostgreSQL.

---

## 2. Plans, Entitlements & Usage Metering

Plans (`plans`) decouple commercial packaging from application authorization through `plan_entitlements` (`@@unique([planId, key])`):

| Entitlement Key | Kind | Meaning | Server Enforcement |
| :--- | :--- | :--- | :--- |
| `max_students` | Numeric (`null` = unlimited) | Active `STUDENT` memberships per tenant | `403 ENTITLEMENT_LIMIT_REACHED` on invite, accept, create, reactivate, or role change |
| `max_teachers` | Numeric (`null` = unlimited) | Active `TEACHER` memberships per tenant | `403 ENTITLEMENT_LIMIT_REACHED` on invite, accept, create, reactivate, or role change |
| `max_courses` | Numeric (`null` = unlimited) | Total courses per tenant | `403 ENTITLEMENT_LIMIT_REACHED` on `POST /api/v1/courses` |
| `max_video_assets` | Numeric (`null` = unlimited) | Total video assets per tenant | `403 ENTITLEMENT_LIMIT_REACHED` on `POST /api/v1/courses/media/direct-upload` |
| `max_video_uploads_per_day` | Numeric (`null` = unlimited) | Daily UTC upload initiations (`usage_records`) | `429 QUOTA_EXCEEDED` on `POST /api/v1/courses/media/direct-upload` |
| `feature_ai_tutor` | Boolean feature flag | Access to `/api/v1/ai-tutor/chat` | `403 FEATURE_NOT_ENTITLED` when disabled on plan |
| `feature_coding_labs` | Boolean feature flag | Authoring coding exercises (`POST /api/v1/coding-labs`) | `403 FEATURE_NOT_ENTITLED` when disabled on plan |

### Concurrency Safety
Seat, course, and daily upload quota checks execute inside `withTenantEntitlementLock` ([entitlementService.ts](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/backend/src/services/billing/entitlementService.ts)), which acquires a transaction-scoped PostgreSQL advisory lock (`pg_advisory_xact_lock(hashtextextended('entitlement:' || tenantId, 0))`). Concurrent requests for the same tenant serialize cleanly and cannot overshoot plan limits.

---

## 3. Subscription States, Grace Period & Data Preservation Policy

`TenantSubscription.status` (`TRIALING`, `ACTIVE`, `PAST_DUE`, `CANCELED`, `EXPIRED`) maps deterministically via `computeAccessState(sub, now)` to one of four runtime access states:

1. **`FULL`:** `ACTIVE` or `TRIALING` with `currentPeriodEnd > now`, or `CANCELED` while the paid period (`currentPeriodEnd > now`) has not yet ended. All entitled writes are permitted.
2. **`GRACE`:** `PAST_DUE` while `gracePeriodEnd > now` (default `BILLING_GRACE_DAYS=7` from `invoice.payment_failed`). Entitled writes remain permitted while the UI displays an overdue warning banner.
3. **`READ_ONLY`:** Trial ended, `PAST_DUE` past `gracePeriodEnd`, `CANCELED` past `currentPeriodEnd`, or `EXPIRED`. Content/member mutations return `402 SUBSCRIPTION_READ_ONLY`.
4. **`NONE`:** Tenant has no subscription row. Treated identically to `READ_ONLY` (`402 SUBSCRIPTION_READ_ONLY`) until a subscription is assigned.

**Zero Silent Data Deletion:** Transitioning to `PAST_DUE`, `CANCELED`, `EXPIRED`, or `READ_ONLY` **never deletes** courses, enrollments, student progress, submissions, grades, or certificates. All existing tenant records remain intact and readable; renewing or reactivating the subscription immediately restores write capabilities.

---

## 4. Webhook Verification, Idempotency & Ordering

Implemented in [billingWebhookService.ts](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/backend/src/services/billing/billingWebhookService.ts):

1. **Raw Body Signature & Timestamp Check:** Express captures `req.rawBody` (`Buffer`). In `MockBillingAdapter`, header `x-mock-billing-signature` (`t=<unix>,v1=<hex_hmac_sha256>`) is verified with `crypto.timingSafeEqual` and bounded by `BILLING_WEBHOOK_TOLERANCE_SECONDS` (default 300s). Invalid, missing, or stale signatures fail with `401 INVALID_WEBHOOK_SIGNATURE` before touching `billing_webhook_events`.
2. **Idempotency Ledger (`billing_webhook_events`):** Enforced by `@@unique([provider, eventId])`.
   - `PROCESSED` or `IGNORED` redeliveries return `200 OK` with `{ duplicate: true }` and are never re-applied.
   - `FAILED` events can be atomically reclaimed (`updateMany` where `status = 'FAILED'`) on provider retry.
3. **Out-of-Order Protection:** `TenantSubscription.lastBillingEventAt` tracks the latest applied `occurredAt`. Events with `occurredAt <= lastBillingEventAt` are recorded as `IGNORED` so delayed webhooks cannot overwrite newer subscription states.

---

## 5. Checklist for Integrating a Real Payment Provider Later

When a live payment provider is selected:
1. Consult the provider's current official SDK/webhook documentation for signature headers, raw-body rules, replay tolerance, and event schemas.
2. Implement a new `BillingProvider` class in `backend/src/integrations/billing/` (keep secret keys strictly in backend env vars, never `VITE_*`).
3. Map provider price/product IDs to `Plan.slug` without trusting client-supplied prices or redirect query flags (`?success=true`).
4. Verify live webhook delivery, signature rejection, duplicate event handling, and subscription renewal in a staging account before enabling in production.
