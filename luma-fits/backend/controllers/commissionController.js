const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');
const { notifyRoles, notifyUser } = require('../utils/notify');

// Computes a salesperson's real withdrawable balance: earned commissions minus
// anything already pending or approved as a withdrawal (so it can't be double-spent).
//
// NOTE: we deliberately query withdrawals by salespersonId ONLY, then filter by
// status in JS — combining an equality filter with a `.where(status,'in',[...])`
// requires a Firestore composite index that isn't created by default, and doing
// so was causing every request here to throw (surfacing as a 500 error).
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
    .where('salespersonId', '==', salespersonId).get();
  const alreadyWithdrawnOrRequested = withdrawalsSnap.docs
    .filter((d) => ['pending', 'approved'].includes(d.data().status))
    .reduce((s, d) => s + d.data().amount, 0);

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
  const amount = Number(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return failure(res, 'A valid positive amount is required', 400);
  if (!req.user.branchId) return failure(res, 'Your account must be assigned to a branch before requesting a withdrawal', 403);

  const userDoc = await db.collection(COLLECTIONS.USERS).doc(req.user.uid).get();
  if (!userDoc.exists) return failure(res, 'User profile not found', 404);
  const profile = userDoc.data();
  if (!profile.bankName || !profile.accountNumber) return failure(res, 'Please add your bank details before requesting a withdrawal', 400);

  const ref = db.collection(COLLECTIONS.WITHDRAWALS).doc();
  const withdrawal = {
    salespersonId: req.user.uid,
    salespersonName: req.user.fullName,
    amount,
    bankName: profile.bankName,
    accountNumber: profile.accountNumber,
    accountName: profile.accountName,
    status: 'pending',
    branchId: req.user.branchId,
    createdAt: new Date().toISOString(),
  };

  // Recheck commission and withdrawal totals transactionally to prevent two
  // simultaneous requests from spending the same earned balance.
  await db.runTransaction(async (tx) => {
    const [commSnap, withdrawalsSnap] = await Promise.all([
      tx.get(db.collection(COLLECTIONS.COMMISSIONS).where('salespersonId', '==', req.user.uid)),
      tx.get(db.collection(COLLECTIONS.WITHDRAWALS).where('salespersonId', '==', req.user.uid)),
    ]);
    let earned = 0;
    commSnap.docs.forEach((doc) => { if (doc.data().status === 'earned') earned += Number(doc.data().amount) || 0; });
    const reserved = withdrawalsSnap.docs.filter((doc) => ['pending', 'approved'].includes(doc.data().status))
      .reduce((sum, doc) => sum + (Number(doc.data().amount) || 0), 0);
    const withdrawableBalance = Math.max(0, earned - reserved);
    if (withdrawableBalance <= 0) throw Object.assign(new Error('You have no withdrawable balance yet — commission must be earned (not pending) before you can request a withdrawal.'), { statusCode: 400 });
    if (amount > withdrawableBalance) throw Object.assign(new Error(`You can withdraw at most ${withdrawableBalance} right now — that's your current earned, unrequested balance.`), { statusCode: 400 });
    tx.create(ref, withdrawal);
  });

  await notifyRoles([ROLES.SUPER_ADMIN, ROLES.ACCOUNTANT], 'withdrawal_request', `${req.user.fullName} requested a withdrawal of ${amount}`);
  return success(res, { id: ref.id, ...withdrawal }, 'Withdrawal request submitted', 201);
});

// PATCH /api/withdrawals/:id  { status: 'approved'|'rejected' }  — admin/accountant only
const reviewWithdrawal = asyncHandler(async (req, res) => {
  const { status, note } = req.body;
  if (!['approved', 'rejected'].includes(status)) {
    return failure(res, 'status must be "approved" or "rejected"', 400);
  }
  const ref = db.collection(COLLECTIONS.WITHDRAWALS).doc(req.params.id);
  let withdrawalData = null;
  await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw Object.assign(new Error('Withdrawal not found'), { statusCode: 404 });
    const data = doc.data();
    if (req.user.role !== ROLES.SUPER_ADMIN && (!req.user.branchId || data.branchId !== req.user.branchId)) {
      throw Object.assign(new Error('You cannot review withdrawals outside your branch'), { statusCode: 403 });
    }
    if (data.status !== 'pending') throw Object.assign(new Error('This withdrawal has already been reviewed'), { statusCode: 400 });
    withdrawalData = data;
    tx.update(ref, { status, note: note || null, reviewedBy: req.user.uid, reviewedAt: new Date().toISOString() });
  });

  await notifyUser(
    withdrawalData.salespersonId,
    'withdrawal_reviewed',
    status === 'approved'
      ? `Your withdrawal request of ${withdrawalData.amount} was approved.`
      : `Your withdrawal request of ${withdrawalData.amount} was rejected.${note ? ` Reason: ${note}` : ''}`,
  );

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: `WITHDRAWAL_${status.toUpperCase()}`,
    entity: 'withdrawal', entityId: req.params.id,
  });

  return success(res, null, `Withdrawal ${status}`);
});

// GET /api/withdrawals  (admin/accountant: all; salesperson: own)
const listWithdrawals = asyncHandler(async (req, res) => {
  let query = db.collection(COLLECTIONS.WITHDRAWALS);
  if (req.user.role === ROLES.SALESPERSON) {
    query = query.where('salespersonId', '==', req.user.uid);
  } else if (req.user.role !== ROLES.SUPER_ADMIN) {
    if (!req.user.branchId) return failure(res, 'Your account must be assigned to a branch', 403);
    query = query.where('branchId', '==', req.user.branchId);
  }
  const snap = await query.get();
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return success(res, list);
});

// GET /api/commissions/overview  (super_admin only) — every salesperson's totals,
// for auditing (e.g. spotting a withdrawal request that shouldn't be possible).
const getCommissionsOverview = asyncHandler(async (req, res) => {
  const { branchId, from, to } = req.query;

  let usersQuery = db.collection(COLLECTIONS.USERS).where('role', '==', ROLES.SALESPERSON);
  if (branchId) usersQuery = usersQuery.where('branchId', '==', branchId);
  const usersSnap = await usersQuery.get();
  const salespeople = usersSnap.docs.map((d) => ({ uid: d.id, ...d.data() }));

  const [commSnap, withdrawalsSnap] = await Promise.all([
    db.collection(COLLECTIONS.COMMISSIONS).get(),
    db.collection(COLLECTIONS.WITHDRAWALS).get(),
  ]);

  const inRange = (iso) => {
    if (!from && !to) return true;
    const d = new Date(iso);
    if (from && d < new Date(from)) return false;
    if (to && d > new Date(to + 'T23:59:59')) return false;
    return true;
  };

  const commissions = commSnap.docs.map((d) => d.data()).filter((c) => inRange(c.createdAt));
  const withdrawals = withdrawalsSnap.docs.map((d) => d.data()).filter((w) => inRange(w.createdAt));

  const overview = salespeople.map((sp) => {
    const myCommissions = commissions.filter((c) => c.salespersonId === sp.uid);
    const myWithdrawals = withdrawals.filter((w) => w.salespersonId === sp.uid);

    const earned = myCommissions.filter((c) => c.status === 'earned').reduce((s, c) => s + c.amount, 0);
    const pendingCommission = myCommissions.filter((c) => c.status === 'pending').reduce((s, c) => s + c.amount, 0);
    const withdrawnApproved = myWithdrawals.filter((w) => w.status === 'approved').reduce((s, w) => s + w.amount, 0);
    const withdrawalsPending = myWithdrawals.filter((w) => w.status === 'pending').reduce((s, w) => s + w.amount, 0);
    const withdrawableBalance = Math.max(0, earned - withdrawnApproved - withdrawalsPending);

    return {
      uid: sp.uid, fullName: sp.fullName, branchId: sp.branchId,
      earned, pendingCommission, withdrawnApproved, withdrawalsPending, withdrawableBalance,
      salesCount: myCommissions.length,
    };
  });

  overview.sort((a, b) => b.earned - a.earned);
  return success(res, overview);
});

// POST /api/commissions/backfill  (super_admin only)
// Recomputes commission for past sales that have no commission record yet —
// typically because the salesperson's rate was set AFTER those sales happened.
// Uses each sale's already-stored item cost/price (no need to re-read products),
// and respects the sale's current delivery status for earned-vs-pending.
const backfillCommissions = asyncHandler(async (req, res) => {
  const [salesSnap, commSnap, usersSnap] = await Promise.all([
    db.collection(COLLECTIONS.SALES).get(),
    db.collection(COLLECTIONS.COMMISSIONS).get(),
    db.collection(COLLECTIONS.USERS).where('role', '==', ROLES.SALESPERSON).get(),
  ]);

  const salesWithCommission = new Set(commSnap.docs.map((d) => d.data().saleId));
  const profileByUid = {};
  usersSnap.docs.forEach((d) => {
    const data = d.data();
    if (data.commissionProfile) profileByUid[d.id] = data.commissionProfile;
  });

  let updatedCount = 0;
  const batch = db.batch();

  for (const saleDoc of salesSnap.docs) {
    const sale = saleDoc.data();
    if (salesWithCommission.has(saleDoc.id)) continue;
    if (['cancelled', 'returned'].includes(sale.deliveryStatus)) continue;
    const profile = profileByUid[sale.salespersonId];
    if (!profile) continue;

    let totalCommission = 0;
    const updatedItems = sale.items.map((item) => {
      const lineProfit = item.lineTotal - item.lineCost;
      let commission = 0;
      if (profile.type === 'percentage') commission = (lineProfit * profile.value) / 100;
      if (profile.type === 'fixed') commission = profile.value * item.quantity;
      totalCommission += commission;
      return { ...item, commission };
    });

    if (totalCommission <= 0) continue;

    const status = ['picked_up', 'delivered'].includes(sale.deliveryStatus) ? 'earned' : 'pending';
    const commRef = db.collection(COLLECTIONS.COMMISSIONS).doc();
    batch.set(commRef, {
      saleId: saleDoc.id, receiptNumber: sale.receiptNumber, salespersonId: sale.salespersonId,
      amount: totalCommission, status, branchId: sale.branchId, createdAt: sale.createdAt, backfilled: true,
    });
    batch.update(saleDoc.ref, { items: updatedItems, commissionAmount: totalCommission, commissionStatus: status });
    updatedCount += 1;
  }

  if (updatedCount > 0) await batch.commit();

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'BACKFILL_COMMISSIONS',
    entity: 'commissions', details: { updatedCount },
  });

  return success(res, { updatedCount }, `Recalculated commission for ${updatedCount} sale(s)`);
});

module.exports = {
  getMyCommissionSummary, requestWithdrawal, reviewWithdrawal, listWithdrawals, getCommissionsOverview, backfillCommissions,
};
