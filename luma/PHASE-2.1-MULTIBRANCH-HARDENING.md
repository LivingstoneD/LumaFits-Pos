# Luma Fits POS — Phase 2.1 Branch and Access Hardening

This checkpoint also tightens branch-scoped data access while the offline checkout work is underway.

## Changes

- Customer lists are scoped to the user's branch plus explicitly shared customers; customer detail, purchase history, updates, and loyalty redemption enforce branch access.
- Loyalty redemption validates a positive whole-number point amount and writes the points balance change and loyalty ledger entry in one Firestore transaction.
- Expense creation validates positive finite amounts, valid dates, active branch assignment when a branch is specified, and allowed categories.
- Expense listing requires a branch assignment for non-super-admin users; expense deletion checks branch ownership and writes an activity log.
- Dashboard overview/trend endpoints reject non-super-admin requests without a branch assignment. Trend requests are bounded to 1–366 days.
- Notifications are only returned/read by their intended user or role and are filtered by branch when a branch is specified.
- Withdrawal requests re-check earned commissions and pending/approved withdrawals inside a Firestore transaction to reduce concurrent double-spend risk.
- Withdrawal review is transactional and branch-scoped for non-super-admin reviewers; withdrawal lists are branch-scoped for managers/accountants.
- User creation validates required fields, enforces an 8-character minimum password, and checks that a non-super-admin's assigned branch exists and is active.
- User listing requires branch assignment for managers and hides bank account details from branch managers.
- Disabling users validates the boolean value, checks the target profile exists, and prevents self-disable.

## Notes

- Shared customers are those with no `branchId`; branch users can see shared customer records but only see purchase history from their own branch. This preserves company-wide customer records while keeping branch sales history scoped.
- Some older records may not have consistent branch metadata. Review and migrate legacy data before enforcing strict branch-specific reporting in production.
- This checkpoint is statically checked only. Firestore Emulator/staging integration tests are still required, particularly for transactional queries, withdrawal concurrency, and legacy customer data.
