const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');

const VALID_CATEGORIES = ['Store Goods Purchase', 'Rent', 'Transport', 'Fuel', 'Packaging', 'Salaries', 'Internet', 'Miscellaneous'];

const createExpense = asyncHandler(async (req, res) => {
  const { category, amount, description, date, branchId } = req.body;
  if (!category || !amount) return failure(res, 'category and amount are required', 400);
  if (!VALID_CATEGORIES.includes(category)) return failure(res, `category must be one of: ${VALID_CATEGORIES.join(', ')}`, 400);

  const targetBranch = req.user.role === ROLES.SUPER_ADMIN ? (branchId || req.user.branchId) : req.user.branchId;

  const expense = {
    category,
    amount: Number(amount),
    description: description || '',
    date: date || new Date().toISOString(),
    branchId: targetBranch,
    recordedBy: req.user.uid,
    createdAt: new Date().toISOString(),
  };
  const ref = await db.collection(COLLECTIONS.EXPENSES).add(expense);

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'CREATE_EXPENSE',
    entity: 'expense', entityId: ref.id, branchId: targetBranch, details: { amount, category },
  });

  return success(res, { id: ref.id, ...expense }, 'Expense recorded', 201);
});

// GET /api/expenses?period=daily|weekly|monthly&branchId=
const listExpenses = asyncHandler(async (req, res) => {
  let query = db.collection(COLLECTIONS.EXPENSES);
  const branchId = req.user.role === ROLES.SUPER_ADMIN ? req.query.branchId : req.user.branchId;
  if (branchId) query = query.where('branchId', '==', branchId);

  const snap = await query.get();
  let expenses = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  expenses.sort((a, b) => new Date(b.date) - new Date(a.date));

  const period = req.query.period;
  if (period) {
    const now = new Date();
    const cutoff = new Date();
    if (period === 'daily') cutoff.setHours(0, 0, 0, 0);
    if (period === 'weekly') cutoff.setDate(now.getDate() - 7);
    if (period === 'monthly') cutoff.setMonth(now.getMonth() - 1);
    expenses = expenses.filter((e) => new Date(e.date) >= cutoff);
  }

  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const byCategory = {};
  expenses.forEach((e) => { byCategory[e.category] = (byCategory[e.category] || 0) + e.amount; });

  return success(res, { expenses, total, byCategory });
});

const deleteExpense = asyncHandler(async (req, res) => {
  const ref = db.collection(COLLECTIONS.EXPENSES).doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return failure(res, 'Expense not found', 404);
  await ref.delete();
  return success(res, null, 'Expense deleted');
});

module.exports = { createExpense, listExpenses, deleteExpense, VALID_CATEGORIES };
