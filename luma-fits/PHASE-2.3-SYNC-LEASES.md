# LumaFits POS — Phase 2.3: Offline synchronization leases

**Status: development checkpoint; not production-ready.**

## Changes

- Added an atomic IndexedDB claim operation for queued offline sales.
- A claimed sale moves from `pending` to `syncing` and records a tab owner plus a time-limited lease.
- The sales page claims a transaction before posting it to the API, preventing two open tabs on the same browser profile from concurrently processing the same queue record.
- A stale `syncing` claim becomes eligible again after its lease expires, allowing recovery after a tab or browser crash.
- Successful synchronization clears the lease and marks the record `synced`.
- Permanent API rejection clears the lease and marks the record `needs_attention`.
- Transient failures clear the lease and return the record to `pending` for a later retry.

## Safety properties and limits

- This is a device-local coordination mechanism. It does not coordinate separate devices, browsers, or branches.
- Server-side idempotency remains mandatory. The lease is not a replacement for the backend idempotency record.
- A lease can expire while a slow request is still in flight. Server idempotency is what prevents duplicate financial effects in that case.
- The manager resolution workflow for `needs_attention` records is still not implemented.
- The system still needs browser-level IndexedDB tests, Firebase Emulator integration tests, and multi-device concurrency tests before production use.

## Verification

The modified inline script and offline-store script should be syntax-checked as part of release validation. Syntax checks alone do not prove IndexedDB transaction behavior or end-to-end synchronization correctness.

## Phase 2.4 — owner-only 2027 Control Centre foundation

- Added server-side owner identity based on the `OWNER_UID` environment variable.
- Added `requireOwner` middleware and `GET /api/owner/access` access-verification endpoint.
- Added `isOwner` to the authenticated profile response; it is derived from the verified Firebase UID and server configuration.
- Added an owner-only Control Centre navigation item and responsive dashboard shell matching the existing ink/champagne LumaFits visual system.
- Removed `super_admin` from staff account creation and rejected attempts to create that role through the API. The owner account must be provisioned separately.
- Kept Firestore direct client access denied. Future private-data endpoints must use `authenticate` + `requireOwner`.
- Added `OWNER-ACCESS-AND-UX.md` with deployment and verification steps.

**Deployment requirement:** configure `OWNER_UID` to the owner's Firebase Authentication UID in the backend environment before the owner workspace becomes accessible. Until configured, the owner access endpoint intentionally returns HTTP 503.

## Phase 2.5 — Owner access security tests

See `PHASE-2.5-SECURITY-TESTS.md` for the automated middleware test suite and real-account deployment checklist. Run `cd backend && npm test` before deploying.
