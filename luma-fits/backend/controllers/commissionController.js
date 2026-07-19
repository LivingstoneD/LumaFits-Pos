const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');

// Computes a salesperson's real withdrawable balance: earned commissions minus
// anything already pending or approved as a withdrawal (so it can't be double-spent).
async function computeWithdrawableBalance(salespersonId) {
  const commSnap = await db.collection(COLLECTIONS.COMMISSIONS)
    .where('salespersonId', '==', salespersonId).get();

  let earned = 0, pending = 0;
  commSnap.docs.forEach((d) => {
    const c = d.data();
    if (c.status === 'earned') earned += c.amount;
    if (c.status === 'pending') pending += c.amount;
  });

  const withdrawalsSnap = await db.collection(COLLECTIONS.WITHDRAWALS)
    .where('salespersonId', '==', salespersonId)
    .where('status', 'in', ['pending', 'approved'])
    .get();
  const alreadyWithdrawnOrRequested = withdrawalsSnap.docs.reduce((s, d) => s + d.data().amount, 0);

  const withdrawableBalance = Math.max(0, earned - alreadyWithdrawnOrRequested);
  return { earned, pending, withdrawableBalance };
}

// GET /api/commissions/my-summary  (salesperson's own dashboard)
const getMyCommissionSummary = asyncHandler(async (req, res) => {
  const { earned, pending, withdrawableBalance } = await computeWithdrawableBalance(req.user.uid);
  return success(res, { earned, pending, withdrawableBalance });
});

// POST /api/withdrawals  (salesperson requests a withdrawal)
const requestWithdrawal = asyncHandler(async (req, res) => {
  const { amount } = req.body;
  if (!amount || amount <= 0) return failure(res, 'A valid amount is required', 400);

  const { withdrawableBalance } = await computeWithdrawableBalance(req.user.uid);

  if (withdrawableBalance <= 0) {
    return failure(res, 'You have no withdrawable balance yet — commission must be earned (not pending) before you can request a withdrawal.', 400);
  }
  if (amount > withdrawableBalance) {
    return failure(res, `You can withdraw at most ${withdrawableBalance} right now — that's your current earned, unrequested balance.`, 400);
  }

  const userDoc = await db.collection(COLLECTIONS.USERS).doc(req.user.uid).get();
  const profile = userDoc.data();
  if (!profile.bankName || !profile.accountNumber) {
    return failure(res, 'Please add your bank details before requesting a withdrawal', 400);
  }

  const withdrawal = {
    salespersonId: req.user.uid,
    salespersonName: req.user.fullName,
    amount: Number(amount),
    bankName: profile.bankName,
    accountNumber: profile.accountNumber,
    accountName: profile.accountName,
    status: 'pending', // pending | approved | rejected
    branchId: req.user.branchId,
    createdAt: new Date().toISOString(),
  };
  const ref = await db.collection(COLLECTIONS.WITHDRAWALS).add(withdrawal);

  await db.collection(COLLECTIONS.NOTIFICATIONS).add({
    type: 'withdrawal_request',
    message: `${req.user.fullName} requested a withdrawal of ${amount}`,
    targetRoles: [ROLES.SUPER_ADMIN, ROLES.ACCOUNTANT],
    read: false,
    createdAt: new Date().toISOString(),
  });

  return success(res, { id: ref.id, ...withdrawal }, 'Withdrawal request submitted', 201);
});

// PATCH /api/withdrawals/:id  { status: 'approved'|'rejected' }  — admin/accountant only
const reviewWithdrawal = asyncHandler(async (req, res) => {
  const { status, note } = req.body;
  if (!['approved', 'rejected'].includes(status)) {
    return failure(res, 'status must be "approved" or "rejected"', 400);
  }
  const ref = db.collection(COLLECTIONS.WITHDRAWALS).doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return failure(res, 'Withdrawal not found', 404);
  if (doc.data().status !== 'pending') return failure(res, 'This withdrawal has already been reviewed', 400);

  await ref.update({
    status, note: note || null, reviewedBy: req.user.uid, reviewedAt: new Date().toISOString(),
  });

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: `WITHDRAWAL_${status.toUpperCase()}`,
    entity: 'withdrawal', entityId: req.params.id,
  });

  return success(res, null, `Withdrawal ${status}`);
});

// GET /api/withdrawals  (admin/accountant: all; salesperson: own)
const listWithdrawals = asyncHandler(async (req, res) => {
  let query = db.collection(COLLECTIONS.WITHDRAWALS).orderBy('createdAt', 'desc');
  if (req.user.role === ROLES.SALESPERSON) {
    query = query.where('salespersonId', '==', req.user.uid);
  }
  const snap = await query.get();
  return success(res, snap.docs.map((d) => ({ id: d.id, ...d.data() })));
});

module.exports = { getMyCommissionSummary, requestWithdrawal, reviewWithdrawal, listWithdrawals };
