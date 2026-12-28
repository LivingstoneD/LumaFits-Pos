# Luma Fits POS — Phase 2.2 Offline Stock Reconciliation

**Status: development checkpoint; not production-ready.** This is a focused correction to the Phase 2 offline foundation.

## Changes in this checkpoint

- Product cache refresh now reapplies stock reservations from pending offline sales instead of replacing the cache with server stock and forgetting unsynchronized sales.
- Pending offline sale records store their cache scope so reservations are applied only to the matching signed-in user/branch catalogue.
- Local stock checks aggregate repeated cart lines by product before checking availability and deducting stock.
- Pre-order products are not locally deducted as physical stock.
- When the server permanently rejects an offline transaction, the POS marks it `needs_attention` and refreshes authoritative stock; still-pending sales are re-applied to the refreshed cache.
- The POS displays a manager-review warning when offline sales are rejected.

## Why this matters

A product-cache refresh could previously reset local stock to the server's balance even while other offline sales remained pending. This could make a device appear to have more stock than it should. Conversely, a rejected offline sale could leave its local stock deduction in place until a later refresh. The updated cache flow derives the local estimate from authoritative stock minus the still-pending local queue, avoiding repeated deductions from an already-adjusted cache.

## Remaining limitations

- This does not reserve inventory globally while devices are offline. Different devices/branches can still sell the same last unit; the server must reject and flag conflicts at synchronization.
- `needs_attention` sales require a manager workflow for reconciliation. The current checkpoint preserves and surfaces them but does not implement a complete manager resolution UI.
- Browser storage can be cleared or lost. Pending transactions must be exported/backed up through a future protected recovery workflow before device replacement or browser data clearing.
- IndexedDB behavior has not been integration-tested in real Chrome/Edge/Android browsers in this environment.
- Full Firebase Emulator/staging tests and physical receipt-printer/barcode-scanner tests remain mandatory before deployment.
