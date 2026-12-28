const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');

const VALID_CATEGORIES = ['Store Goods Purchase', 'Rent', 'Transport', 'Fuel', 'Packaging', 'Salaries', 'Internet', 'Miscellaneous'];

function canAccessBranch(user, branchId) {
  return user.role === ROLES.SUPER_ADMIN || (!!user.branchId && !!branchId && user.branchId === branchId);
}

const createExpense = asyncHandler(async (req, res) => {
  const { category, amount, description, date, branchId } = req.body;
  const numericAmount = Number(amount);
  if (!category || amount === undefined || amount === null || amount === '') return failure(res, 'category and amount are required', 400);
  if (!VALID_CATEGORIES.includes(category)) return failure(res, `category must be one of: ${VALID_CATEGORIES.join(', ')}`, 400);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) return failure(res, 'amount must be a positive valid number', 400);

  const targetBranch = req.user.role === ROLES.SUPER_ADMIN ? (branchId || req.user.branchId || null) : req.user.branchId;
  if (req.user.role !== ROLES.SUPER_ADMIN && !targetBranch) return failure(res, 'Your account must be assigned to a branch', 403);
  if (targetBranch) {
    const branchDoc = await db.collection(COLLECTIONS.BRANCHES).doc(targetBranch).get();
    if (!branchDoc.exists || branchDoc.data().active === false) return failure(res, 'Selected branch does not exist or is inactive', 400);
  }
  const parsedDate = date ? Date.parse(date) : Date.now();
  if (!Number.isFinite(parsedDate)) return failure(res, 'date must be a valid date', 400);

  const expense = {
    category, amount: numericAmount,
    description: typeof description === 'string' ? description.trim() : '',
    date: new Date(parsedDate).toISOString(),
    branchId: targetBranch,
    recordedBy: req.user.uid,
    createdAt: new Date().toISOString(),
  };
  const ref = await db.collection(COLLECTIONS.EXPENSES).add(expense);

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'CREATE_EXPENSE',
    entity: 'expense', entityId: ref.id, branchId: targetBranch, details: { amount: numericAmount, category },
  });

  return success(res, { id: ref.id, ...expense }, 'Expense recorded', 201);
});

// GET /api/expenses?period=daily|weekly|monthly&branchId=
const listExpenses = asyncHandler(async (req, res) => {
  let query = db.collection(COLLECTIONS.EXPENSES);
  const branchId = req.user.role === ROLES.SUPER_ADMIN ? req.query.branchId : req.user.branchId;
  if (req.user.role !== ROLES.SUPER_ADMIN && !branchId) return failure(res, 'Your account must be assigned to a branch', 403);
  if (branchId) query = query.where('branchId', '==', branchId);

  const snap = await query.get();
  let expenses = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  expenses.sort((a, b) => new Date(b.date) - new Date(a.date));

  const period = req.query.period;
  if (period && !['daily', 'weekly', 'monthly'].includes(period)) return failure(res, 'period must be daily, weekly or monthly', 400);
  if (period) {
    const now = new Date();
    const cutoff = new Date();
    if (period === 'daily') cutoff.setHours(0, 0, 0, 0);
    if (period === 'weekly') cutoff.setDate(now.getDate() - 7);
    if (period === 'monthly') cutoff.setMonth(now.getMonth() - 1);
    expenses = expenses.filter((e) => new Date(e.date) >= cutoff);
  }

  const total = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const byCategory = {};
  expenses.forEach((e) => { byCategory[e.category] = (byCategory[e.category] || 0) + (Number(e.amount) || 0); });

  return success(res, { expenses, total, byCategory });
});

const deleteExpense = asyncHandler(async (req, res) => {
  const ref = db.collection(COLLECTIONS.EXPENSES).doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return failure(res, 'Expense not found', 404);
  if (!canAccessBranch(req.user, doc.data().branchId)) return failure(res, 'You cannot delete expenses outside your branch', 403);
  await ref.delete();
  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'DELETE_EXPENSE',
    entity: 'expense', entityId: req.params.id, branchId: doc.data().branchId,
  });
  return success(res, null, 'Expense deleted');
});

module.exports = { createExpense, listExpenses, deleteExpense, VALID_CATEGORIES };
