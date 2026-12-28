# LumaFits POS — Phase 1 backend hardening notes

This change set is an initial hardening pass, not a complete production release.

## Updated

- Sales checkout now validates discount/tax, payment methods and amounts, and positive whole-number quantities.
- Duplicate cart lines are aggregated before stock validation and stock deduction.
- Checkout verifies each product belongs to the selected branch and rejects inactive products or invalid stored price/quantity values.
- Checkout requires a branch to be selected/assigned and compares payment totals to the sale total to two decimal places.
- Sale retrieval now checks branch ownership; salespeople can retrieve only their own sales.
- Non-super-admin sales listing now fails closed if the user's profile has no branch assignment.
- Product lookup by ID, barcode, history, update, delete, and stock adjustment now enforce branch access.
- Product update numeric fields are validated as non-negative values.
- Stock adjustments require positive whole-number quantities.
- Cancellation/return processing reads product and commission documents before performing transaction writes, aggregates duplicate sale lines, and checks branch access.

## Still required before production

- Add idempotency keys to checkout so retries cannot create duplicate sales.
- Build IndexedDB-backed offline checkout and a durable synchronization queue; the current service worker alone does not provide offline sales.
- Review all controllers for branch scoping, including customers, expenses, commissions, withdrawals, notifications, reports, and transfers.
- Add automated unit/integration tests using a Firebase emulator or isolated test project.
- Validate returns/refunds and payment reversal workflows; marking a sale returned does not itself refund money.
- Replace full-collection JavaScript filtering with indexed queries and cursor pagination where needed.
- Validate branch existence and enforce a documented role/permission matrix.
- Review CORS production configuration and first-login password-change enforcement.

## Verification

All backend JavaScript files passed `node --check` syntax validation. This is not a substitute for integration tests against Firestore. Test in a staging Firebase project before deploying to production.
