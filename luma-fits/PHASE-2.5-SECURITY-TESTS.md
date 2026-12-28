# Phase 2.5 — Owner access security tests

## What changed

- Added automated tests using Node's built-in test runner. No extra npm dependency is required.
- Tests cover missing bearer tokens, revoked/invalid tokens, missing and disabled user profiles, exact-UID owner identity, owner access fail-closed behaviour, role checks, and cross-branch access attempts.
- Added `npm test` as the backend test command.

## Run the tests

From the `backend` directory:

```bash
npm test
```

The test suite uses mocked Firebase Authentication and Firestore responses. It validates middleware behaviour but does not connect to the live Firebase project, Render deployment, or actual staff accounts.

## Deployment verification checklist

After setting `OWNER_UID` in the backend host and redeploying, verify with real accounts:

| Test | Expected result |
|---|---|
| Owner opens the Control Centre | Access granted |
| Staff opens `/owner.html` directly | Redirected away from the private area |
| Staff requests `GET /api/owner/access` | HTTP 403 |
| Backend has no `OWNER_UID` configured | HTTP 503 from owner access endpoint |
| Staff tries to create a `super_admin` account | HTTP 403 |
| Staff requests another branch's records | HTTP 403 |
| Disabled account uses an old session | HTTP 403 after profile check / token revocation |

## Important limits

- These are automated middleware tests, not a full penetration test or live deployment certification.
- Existing `super_admin` accounts still retain their legacy business-administration permissions. They do not gain personal Control Centre access unless their Firebase UID matches `OWNER_UID`.
- Before adding finance, debt, trading, school, or habit records, complete the real-account deployment checks above and review existing super-admin accounts.
