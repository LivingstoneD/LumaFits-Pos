# Luma Fits POS — Phase 2 Offline Checkout Foundation

**Status: development checkpoint; not production-ready. Do not deploy this ZIP to the live store yet.**

## Implemented in this checkpoint

- Added an IndexedDB-backed local store for product snapshots, category/settings caches, and pending sales.
- Added atomic local queueing: the pending transaction and local stock decrement are saved in the same IndexedDB transaction.
- Added a POS connectivity/status banner and pending-sales count.
- Added an explicit synchronization action and automatic synchronization attempts when the sales page opens online or connectivity returns.
- Reuses the backend idempotency key when a network timeout may have happened after a server commit.
- Marks server-rejected pending transactions as `needs_attention` instead of retrying them indefinitely.
- Caches the last successfully loaded product catalogue, categories, and store settings for the assigned user/branch scope.
- Uses the cached barcode/SKU list when offline; camera scanning still depends on the browser and the optional scanner library being available.
- Adds a client price snapshot. The backend compares it with the authoritative current price and rejects stale carts rather than silently synchronizing at a different price.
- Records the original client checkout time (bounded to 30 days in the past and 5 minutes in the future) separately from server recording time.
- Updates the service-worker shell cache and attempts to cache the critical Firebase and barcode-scanner CDN scripts.
- Offline checkout is currently limited to cash payments because a disconnected app cannot verify bank transfer/QR confirmations. POS, transfer, and QR payments require reconnecting.
- Offline checkout requires a user assigned to a specific branch. The current sales page does not yet provide a branch picker for unassigned super-admin accounts.

## Important limitations before production

1. **This is not a finished offline POS.** It is an initial queue-and-sync implementation that requires integration testing and further hardening.
2. Pending sales are stored only in the browser profile/device where they were created. Clearing browser data, uninstalling the PWA, or losing the device can lose unsynchronized transactions. The app must warn staff and operational procedures must prohibit clearing local data while the queue is non-empty.
3. Cached inventory is a local estimate. Another device or branch can sell the same stock while a device is offline. The server rejects stock conflicts during synchronization and the queue marks those records for manager review; it cannot guarantee global stock correctness while disconnected.
4. A locally printed offline receipt is explicitly provisional. The server assigns its official receipt number after synchronization.
5. Offline sale synchronization requires a valid authenticated session and a connection to the backend. If the session expires, the user must reconnect and authenticate again before synchronization.
6. The service worker's attempt to cache external CDN scripts is best-effort. The first online install/load must complete successfully before offline use can be expected. If a CDN asset could not be cached, the POS may not start offline on that device.
7. Only the sales page has been connected to the offline queue. Other management pages and reports still require connectivity.
8. This environment has no connected Firebase Emulator/staging project or real device/browser test rig. Syntax checks are not integration tests.

## Required test plan before any production deployment

- Run all existing backend endpoints against a Firebase Emulator or isolated staging Firebase project.
- Verify online checkout, same-key retry, changed-payload same-key rejection, stale-price rejection, and one-time stock deduction.
- Load products while online, disconnect, complete a cash sale, refresh/close/reopen the PWA, and verify the pending transaction survives.
- Reconnect and verify the pending transaction creates exactly one server sale and deducts stock exactly once.
- Simulate a timeout after server commit and confirm retry does not create a duplicate sale.
- Create an inventory conflict while one device is offline; verify the rejected transaction remains visible and is marked for manager review.
- Verify offline cash-only restrictions and branch/user mismatch handling.
- Test Chrome/Edge on Windows, Chrome on Android, a tablet, the actual receipt printer, and each barcode scanner model.
- Test browser storage quota errors, device restart, expired authentication, server outage, and service-worker update behavior.
- Confirm backup/restore and a documented recovery process for pending local transactions.

## Deployment guidance

Keep this checkpoint separate from the live project. Do not deploy it as the completed version. Continue implementation and staging tests first, then produce a final release package with a complete change log and deployment/migration checklist.
