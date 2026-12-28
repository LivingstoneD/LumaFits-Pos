# Phase 2.6 — Owner Personal Finance Tracker

## Included
- Owner-only personal finance API under `/api/owner/finance/*`.
- Starting baseline for personal savings and monthly personal budget.
- Personal income, expense, savings addition and savings withdrawal records.
- Individual creditor/debt records with original and remaining balances.
- Debt repayments are written as personal ledger transactions and update the debt balance atomically in a Firestore transaction.
- Dashboard totals for recorded income, expenses, savings balance, debt outstanding and current-month budget remaining.
- Responsive finance page linked from the 2027 Control Centre.
- Private API responses are marked `no-store`; service worker caches only the static page shell, never API data.

## Data isolation
All records are stored under `ownerPersonal/v1/users/{Firebase UID}/...`. Every route first runs `authenticate` and `requireOwner`; `requireOwner` checks the server-side `OWNER_UID` environment variable against the verified Firebase UID. No client-supplied UID is used to select the data owner. Firestore direct-client access remains denied by `firestore.rules`.

## Deployment
1. Keep `OWNER_UID` set on the backend service in Render to the exact Firebase Authentication UID of the owner.
2. Deploy the backend and frontend files together.
3. Sign in with the owner account and open **2027 Control Centre → Money & finances**.
4. Enter the current personal savings and monthly personal budget baseline.
5. Add current debts as individual creditors. Then start recording personal income and expenses.
6. Test with a staff account: `/api/owner/finance/overview` must return HTTP 403. Do not use a staff account to test by entering real owner data.

## Important accounting notes
- Amounts are stored as integer kobo to avoid floating-point currency rounding errors.
- Business sales, stock purchases, shop expenses, owner withdrawals and business cash balances are deliberately excluded. Do not record the same business revenue as personal income until money is actually taken out for personal use.
- Debt repayments are recorded as a separate transaction type and reduce the selected creditor's remaining balance.
- The baseline is a starting snapshot, not a transaction. Savings balance is calculated as starting savings + savings additions − savings withdrawals. Once savings activity exists, the starting savings baseline is locked to prevent accidental rewriting of history.
- The overview uses up to the latest 1,000 personal transactions and 300 debt records for its all-time summary. Current-month expense totals are queried separately by date range. The transaction history page currently shows the latest 12 entries; the API supports date filters and bounded limits for future reporting UI.
- The monthly budget is a tracking reference, not an automatic spending limit. It does not block transactions.

## Verification limits
Backend JavaScript syntax and the existing 7 authentication/owner security tests passed locally. No live Firebase/Render deployment, Firestore integration test, staff-account test against production, or end-to-end browser test has been performed. Complete those checks before entering sensitive financial records.
