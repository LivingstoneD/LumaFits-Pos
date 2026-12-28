# LumaFits POS — Phase 1.1 reliability and security update

This update builds on the initial hardening pass. It is still a staging candidate, not a production release.

## Added or corrected

- **Checkout idempotency:** `POST /api/sales` now requires an `Idempotency-Key` header. The backend hashes the user/key pair, binds it to a checkout payload hash, and returns the original sale on a same-key/same-payload retry. Reusing a key for a different payload returns HTTP 409.
- **Frontend retry key:** the checkout screen persists a pending key for the exact checkout payload and reuses it after a network/timeout failure. A changed payload receives a new key.
- **Atomic loyalty accounting:** customer `totalSpent`, loyalty points, and the sale-linked loyalty ledger entry are written in the same Firestore transaction as the sale; a missing or cross-branch customer is rejected.
- **Stock transfer authorization:** managers can transfer only from their assigned branch; super admins must specify the source branch. Source and destination branches must exist and be active, product/source ownership is checked, quantity must be a positive whole number, and both transfer ledger entries are written in the same transaction.
- **Firestore transaction ordering:** destination product lookup is completed before stock transfer writes are staged.
- **Forced password change:** the backend now blocks protected API routes while `mustChangePassword` is true, except profile retrieval and the password-change completion endpoint. The completion endpoint updates Firebase Auth before clearing the profile flag.
- **CORS allowlist:** browser origins must match `FRONTEND_URL` in production. Development localhost origins are permitted only outside production; requests without an Origin header remain allowed for server-to-server clients.
- **Branch listing:** non-super-admin users receive only their assigned active branch.

## Important limitations

- Idempotency and loyalty accounting are transactional. Notifications and audit logging remain best-effort and should be moved to a durable outbox/worker in a later phase.
- The offline transaction queue and IndexedDB checkout are not implemented yet.
- This update has only been statically checked in the available environment. It has not been exercised against a Firebase Emulator or staging project.
- Ensure `FRONTEND_URL` contains every legitimate production frontend origin, comma-separated if necessary. Otherwise browser requests will be blocked by CORS.
- Deploy the frontend and backend together because the password-change endpoint and checkout idempotency header are now required by the updated client/server flow.

## Pre-deployment test checklist

1. Create a sale; repeat the same request with the same key and identical payload; verify only one sale and one stock deduction exist.
2. Reuse a key with a different payload; expect HTTP 409 and no new sale.
3. Send a sale without an idempotency key; expect HTTP 400.
4. Attempt to transfer stock as a manager from another branch; expect HTTP 403.
5. Attempt transfers to a missing/inactive branch or with fractional/negative quantity; expect rejection and no stock changes.
6. Sign in as a user with `mustChangePassword: true`; verify other API routes are blocked until password change completes.
7. Verify approved production frontend origins work and unapproved origins are rejected.
8. Test all changes against a staging Firebase project before production deployment.
