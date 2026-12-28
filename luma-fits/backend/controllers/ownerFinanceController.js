const { db, admin } = require('../config/firebase');
const { success, failure } = require('../utils/response');
const { toKobo, validDate, cleanText } = require('../utils/ownerFinanceValidation');

const users = () => db.collection('ownerPersonal').doc('v1').collection('users');
const account = (uid) => users().doc(uid);
const transactions = (uid) => account(uid).collection('transactions');
const debts = (uid) => account(uid).collection('debts');
const settings = (uid) => account(uid).collection('private').doc('financeSettings');

function serialize(doc) {
  const d = doc.data();
  return { id: doc.id, ...d, amount: d.amountKobo == null ? undefined : d.amountKobo / 100, originalAmount: d.originalAmountKobo == null ? undefined : d.originalAmountKobo / 100, remainingAmount: d.remainingAmountKobo == null ? undefined : d.remainingAmountKobo / 100 };
}

exports.getOverview = async (req, res) => {
  try {
    const uid = req.user.uid;
    const lagosParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const dateParts = Object.fromEntries(lagosParts.map((part) => [part.type, part.value]));
    const localToday = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
    const monthStart = `${dateParts.year}-${dateParts.month}-01`;
    const [txSnap, debtSnap, settingsSnap, monthSnap] = await Promise.all([
      transactions(uid).orderBy('date', 'desc').limit(1000).get(),
      debts(uid).orderBy('createdAt', 'desc').limit(300).get(),
      settings(uid).get(),
      transactions(uid).where('date', '>=', monthStart).where('date', '<=', localToday).orderBy('date', 'desc').get(),
    ]);
    const tx = txSnap.docs.map(serialize);
    const debtList = debtSnap.docs.map(serialize);
    const totals = { income: 0, expenses: 0, savingsAdded: 0, savingsWithdrawn: 0, debtPaid: 0 };
    tx.forEach((item) => {
      if (item.type === 'income') totals.income += item.amount;
      if (item.type === 'expense') totals.expenses += item.amount;
      if (item.type === 'savings_add') totals.savingsAdded += item.amount;
      if (item.type === 'savings_withdrawal') totals.savingsWithdrawn += item.amount;
      if (item.type === 'debt_payment') totals.debtPaid += item.amount;
    });
    const baseline = settingsSnap.exists ? settingsSnap.data() : {};
    const initialSavings = (baseline.initialSavingsKobo || 0) / 100;
    const monthExpenses = monthSnap.docs.reduce((sum, doc) => { const item = doc.data(); return sum + (item.type === 'expense' ? (item.amountKobo || 0) / 100 : 0); }, 0);
    const debtOutstanding = debtList.reduce((sum, item) => sum + (item.remainingAmount || 0), 0);
    return success(res, {
      currency: 'NGN',
      baseline: { initialSavings, monthlyBudget: (baseline.monthlyBudgetKobo || 0) / 100, setupComplete: Boolean(baseline.setupComplete) },
      totals: { ...totals, savingsBalance: initialSavings + totals.savingsAdded - totals.savingsWithdrawn, debtOutstanding, totalDebtRecorded: debtList.reduce((s, d) => s + (d.originalAmount || 0), 0), monthExpenses, budgetRemaining: Math.max(0, ((baseline.monthlyBudgetKobo || 0) / 100) - monthExpenses) },
      debts: debtList,
      recentTransactions: tx.slice(0, 12),
    });
  } catch (err) {
    console.error('[OWNER FINANCE OVERVIEW]', err.message);
    return failure(res, 'Unable to load your personal finance records', 500);
  }
};

exports.saveBaseline = async (req, res) => {
  const initialSavingsKobo = Number(req.body.initialSavings) === 0 ? 0 : toKobo(req.body.initialSavings);
  const monthlyBudgetKobo = Number(req.body.monthlyBudget) === 0 ? 0 : toKobo(req.body.monthlyBudget);
  if (initialSavingsKobo === null || monthlyBudgetKobo === null) return failure(res, 'Enter valid non-negative savings and monthly budget amounts');
  try {
    const settingsRef = settings(req.user.uid);
    const existing = await settingsRef.get();
    if (existing.exists) {
      const savingsEntries = await transactions(req.user.uid).where('type', 'in', ['savings_add', 'savings_withdrawal']).limit(1).get();
      if (!savingsEntries.empty) return failure(res, 'Your savings baseline is locked because savings activity has already been recorded. Contact support before changing the starting figure.', 409);
    }
    await settingsRef.set({ initialSavingsKobo, monthlyBudgetKobo, setupComplete: true, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return success(res, { initialSavings: initialSavingsKobo / 100, monthlyBudget: monthlyBudgetKobo / 100, setupComplete: true }, 'Starting finance baseline saved');
  } catch (err) {
    console.error('[OWNER FINANCE BASELINE]', err.message);
    return failure(res, 'Unable to save your finance baseline', 500);
  }
};

exports.listTransactions = async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 300);
    let query = transactions(req.user.uid);
    if (req.query.from) {
      if (!validDate(req.query.from)) return failure(res, 'Invalid start date');
      query = query.where('date', '>=', req.query.from);
    }
    if (req.query.to) {
      if (!validDate(req.query.to)) return failure(res, 'Invalid end date');
      query = query.where('date', '<=', req.query.to);
    }
    const snap = await query.orderBy('date', 'desc').limit(limit).get();
    return success(res, snap.docs.map(serialize));
  } catch (err) {
    console.error('[OWNER FINANCE TRANSACTIONS]', err.message);
    return failure(res, 'Unable to load transactions', 500);
  }
};

exports.createTransaction = async (req, res) => {
  const allowed = ['income', 'expense', 'savings_add', 'savings_withdrawal'];
  const amountKobo = toKobo(req.body.amount);
  const date = req.body.date;
  const category = cleanText(req.body.category, 50);
  const note = cleanText(req.body.note, 240);
  if (!allowed.includes(req.body.type)) return failure(res, 'Choose a valid transaction type');
  if (!amountKobo) return failure(res, 'Enter an amount greater than zero');
  if (!validDate(date)) return failure(res, 'Enter a valid transaction date');
  if (!category) return failure(res, 'A category is required');
  try {
    const ref = transactions(req.user.uid).doc();
    const record = { type: req.body.type, amountKobo, date, category, note, createdAt: admin.firestore.FieldValue.serverTimestamp() };
    if (req.body.type === 'savings_withdrawal') {
      await db.runTransaction(async (t) => {
        const [baselineSnap, savingsSnap] = await Promise.all([
          t.get(settings(req.user.uid)),
          t.get(transactions(req.user.uid).where('type', 'in', ['savings_add', 'savings_withdrawal'])),
        ]);
        const baseline = baselineSnap.exists ? (baselineSnap.data().initialSavingsKobo || 0) : 0;
        let balance = baseline;
        savingsSnap.docs.forEach((doc) => {
          const item = doc.data();
          balance += item.type === 'savings_add' ? item.amountKobo : -item.amountKobo;
        });
        if (amountKobo > balance) throw Object.assign(new Error('Savings withdrawal cannot exceed your recorded savings balance'), { statusCode: 400 });
        t.create(ref, record);
      });
    } else {
      await ref.create(record);
    }
    return success(res, { id: ref.id, type: req.body.type, amount: amountKobo / 100, date, category, note }, 'Personal transaction recorded', 201);
  } catch (err) {
    if (err.statusCode) return failure(res, err.message, err.statusCode);
    console.error('[OWNER FINANCE CREATE TX]', err.message);
    return failure(res, 'Unable to record transaction', 500);
  }
};

exports.createDebt = async (req, res) => {
  const creditor = cleanText(req.body.creditor, 80);
  const originalAmountKobo = toKobo(req.body.amount);
  const date = req.body.date;
  const note = cleanText(req.body.note, 240);
  if (!creditor) return failure(res, 'Enter the creditor name');
  if (!originalAmountKobo) return failure(res, 'Enter a debt amount greater than zero');
  if (!validDate(date)) return failure(res, 'Enter a valid date');
  try {
    const ref = debts(req.user.uid).doc();
    await ref.create({ creditor, originalAmountKobo, remainingAmountKobo: originalAmountKobo, date, note, status: 'open', createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    return success(res, { id: ref.id, creditor, originalAmount: originalAmountKobo / 100, remainingAmount: originalAmountKobo / 100, date, status: 'open' }, 'Debt added', 201);
  } catch (err) {
    console.error('[OWNER FINANCE CREATE DEBT]', err.message);
    return failure(res, 'Unable to add debt', 500);
  }
};

exports.payDebt = async (req, res) => {
  const amountKobo = toKobo(req.body.amount);
  const date = req.body.date;
  const note = cleanText(req.body.note, 240);
  const debtId = cleanText(req.params.debtId, 120);
  if (!amountKobo) return failure(res, 'Enter a payment greater than zero');
  if (!validDate(date)) return failure(res, 'Enter a valid payment date');
  try {
    const uid = req.user.uid;
    const debtRef = debts(uid).doc(debtId);
    const txRef = transactions(uid).doc();
    await db.runTransaction(async (t) => {
      const snap = await t.get(debtRef);
      if (!snap.exists) throw Object.assign(new Error('Debt record not found'), { statusCode: 404 });
      const debt = snap.data();
      if (amountKobo > debt.remainingAmountKobo) throw Object.assign(new Error('Payment cannot exceed the remaining debt'), { statusCode: 400 });
      const remaining = debt.remainingAmountKobo - amountKobo;
      t.update(debtRef, { remainingAmountKobo: remaining, status: remaining === 0 ? 'paid' : 'open', updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      t.create(txRef, { type: 'debt_payment', amountKobo, date, category: 'Debt repayment', debtId, creditor: debt.creditor, note, createdAt: admin.firestore.FieldValue.serverTimestamp() });
    });
    return success(res, { transactionId: txRef.id, debtId, amount: amountKobo / 100 }, 'Debt repayment recorded');
  } catch (err) {
    if (err.statusCode) return failure(res, err.message, err.statusCode);
    console.error('[OWNER FINANCE DEBT PAYMENT]', err.message);
    return failure(res, 'Unable to record debt repayment', 500);
  }
};
