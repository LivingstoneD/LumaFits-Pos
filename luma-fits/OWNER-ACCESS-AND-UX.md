# Owner-only Control Centre — Phase 1 foundation

## What this phase adds

- A server-side owner identity check based on `OWNER_UID` (Firebase Authentication UID).
- `isOwner` is derived by the backend; it is not accepted from a browser request or Firestore role field.
- `GET /api/owner/access` verifies owner access. It returns 403 for every other signed-in user and 503 until `OWNER_UID` is configured.
- The owner-only navigation item is rendered only for the verified owner profile.
- `owner.html` repeats the server access check and redirects non-owners.
- Staff creation no longer offers the `super_admin` role, and the API rejects attempts to create that role. Owner identity is never provisioned through staff management.
- Firestore client rules continue to deny all direct client reads/writes. Future private-data APIs must use `authenticate` and `requireOwner`.
- A responsive owner dashboard shell follows the existing LumaFits ink/champagne visual language and typography.

## Required deployment configuration

1. In Firebase Console → Authentication → Users, locate the existing owner login and copy its **UID**. Do not use the email address.
2. In the backend hosting environment (Render), add `OWNER_UID` with that exact UID.
3. Redeploy/restart the backend.
4. Sign in using the owner account and confirm the `2027 Control Centre` navigation item appears.
5. Sign in using a staff account and confirm the item does not appear.
6. While signed in as staff, request `GET /api/owner/access`; it must return HTTP 403. Before setting `OWNER_UID`, the endpoint returns HTTP 503 for all accounts.

## Important migration check

Before production rollout, review Firebase Authentication and the `users` collection for any existing accounts with the `super_admin` role. The new owner allowlist is independent of that legacy role. Existing super-admin users do **not** gain owner access unless their Firebase UID exactly matches `OWNER_UID`. The staff UI/API no longer permits creating additional super-admin users.

## Security rule for future phases

Every personal-data endpoint (finance, savings, debts, trading journal, education, habits, reviews and personal reports) must be mounted behind `authenticate` and `requireOwner`. Never rely on hidden navigation, client-side checks, or a Firestore `role` value to protect personal records. Keep all direct Firestore client access denied. Never cache personal API responses in the service worker.

## UI/UX direction

- Preserve LumaFits ink, champagne-gold and warm-neutral design tokens.
- Keep business and personal workspaces visually distinct while maintaining consistent typography, spacing, buttons and responsive behaviour.
- Optimise for Android/mobile first: readable cards, one-column layouts on narrow screens, touch-friendly controls and short forms.
- Show clear empty states and progress cues rather than fabricated metrics.
- Use quick daily-entry flows and defer complex reports to weekly/monthly views.
