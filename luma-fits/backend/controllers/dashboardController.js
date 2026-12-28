const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler } = require('../middleware/errorHandler');

function startOf(period) {
  const d = new Date();
  if (period === 'today') d.setHours(0, 0, 0, 0);
  if (period === 'week') d.setDate(d.getDate() - 7);
  if (period === 'month') d.setMonth(d.getMonth() - 1);
  if (period === 'year') d.setFullYear(d.getFullYear() - 1);
  return d;
}

// GET /api/dashboard/overview?branchId=
const getOverview = asyncHandler(async (req, res) => {
  const branchId = req.user.role === ROLES.SUPER_ADMIN ? req.query.branchId : req.user.branchId;
  if (req.user.role !== ROLES.SUPER_ADMIN && !branchId) return failure(res, 'Your account must be assigned to a branch', 403);

  let salesQuery = db.collection(COLLECTIONS.SALES);
  if (branchId) salesQuery = salesQuery.where('branchId', '==', branchId);
  let expensesQuery = db.collection(COLLECTIONS.EXPENSES);
  if (branchId) expensesQuery = expensesQuery.where('branchId', '==', branchId);
  let productsQuery = db.collection(COLLECTIONS.PRODUCTS).where('active', '==', true);
  if (branchId) productsQuery = productsQuery.where('branchId', '==', branchId);
  let withdrawalsQuery = db.collection(COLLECTIONS.WITHDRAWALS).where('status', '==', 'pending');
  if (branchId) withdrawalsQuery = withdrawalsQuery.where('branchId', '==', branchId);

  // Firestore reads are independent; parallel execution reduces total wait time.
  const [salesSnap, expensesSnap, productsSnap, pendingWithdrawalsSnap] = await Promise.all([
    salesQuery.get(), expensesQuery.get(), productsQuery.get(), withdrawalsQuery.get()
  ]);
  const sales = salesSnap.docs.map((d) => d.data()).filter((s) => !['cancelled', 'returned'].includes(s.deliveryStatus));

  const sumSince = (period) => sales
    .filter((s) => new Date(s.createdAt) >= startOf(period))
    .reduce((acc, s) => ({ revenue: acc.revenue + s.total, count: acc.count + 1 }), { revenue: 0, count: 0 });

  const today = sumSince('today');
  const week = sumSince('week');
  const month = sumSince('month');
  const year = sumSince('year');

  const grossProfit = sales.reduce((s, sale) => s + sale.grossProfit, 0);

  const totalExpenses = expensesSnap.docs.reduce((s, d) => s + d.data().amount, 0);

  const netProfit = grossProfit - totalExpenses;

  let stockValue = 0, lowStock = 0;
  productsSnap.docs.forEach((d) => {
    const p = d.data();
    stockValue += p.costPrice * p.quantity;
    if (p.quantity <= p.minStockLevel) lowStock += 1;
  });

  const pendingDeliveries = sales.filter((s) => s.deliveryStatus === 'pending_delivery').length;

  // Top products
  const productTotals = {};
  sales.forEach((s) => s.items.forEach((i) => {
    productTotals[i.name] = (productTotals[i.name] || 0) + i.quantity;
  }));
  const topProducts = Object.entries(productTotals)
    .sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([name, qty]) => ({ name, qty }));

  // Top salespersons
  const spTotals = {};
  sales.forEach((s) => {
    spTotals[s.salespersonName] = (spTotals[s.salespersonName] || 0) + s.total;
  });
  const topSalespersons = Object.entries(spTotals)
    .sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([name, total]) => ({ name, total }));

  return success(res, {
    sales: { today: today.revenue, week: week.revenue, month: month.revenue, year: year.revenue },
    revenue: year.revenue,
    grossProfit: req.user.role === ROLES.SUPER_ADMIN ? grossProfit : undefined,
    netProfit: req.user.role === ROLES.SUPER_ADMIN ? netProfit : undefined,
    expenses: req.user.role === ROLES.SUPER_ADMIN ? totalExpenses : undefined,
    stockValue: req.user.role === ROLES.SUPER_ADMIN ? stockValue : undefined,
    lowStockCount: lowStock,
    pendingDeliveries,
    pendingWithdrawals: pendingWithdrawalsSnap.size,
    topProducts,
    topSalespersons,
  });
});

// GET /api/dashboard/trend?metric=sales|revenue|expenses|profit&days=30
const getTrend = asyncHandler(async (req, res) => {
  const branchId = req.user.role === ROLES.SUPER_ADMIN ? req.query.branchId : req.user.branchId;
  if (req.user.role !== ROLES.SUPER_ADMIN && !branchId) return failure(res, 'Your account must be assigned to a branch', 403);
  const requestedDays = Number(req.query.days) || 30;
  if (!Number.isSafeInteger(requestedDays) || requestedDays < 1 || requestedDays > 366) return failure(res, 'days must be a whole number between 1 and 366', 400);
  const days = requestedDays;
  const since = new Date();
  since.setDate(since.getDate() - days);

  // A range filter (createdAt >=) combined with an equality filter (branchId) on
  // a different field needs a composite index. Avoid that by filtering on
  // branchId only in Firestore (or nothing at all), and applying the date range
  // in JS afterward — fine at this scale.
  let salesQuery = db.collection(COLLECTIONS.SALES);
  if (branchId) salesQuery = salesQuery.where('branchId', '==', branchId);
  const salesSnap = await salesQuery.get();

  const byDay = {};
  salesSnap.docs.forEach((d) => {
    const s = d.data();
    if (['cancelled', 'returned'].includes(s.deliveryStatus)) return;
    if (new Date(s.createdAt) < since) return;
    const day = s.createdAt.slice(0, 10);
    if (!byDay[day]) byDay[day] = { revenue: 0, profit: 0, count: 0 };
    byDay[day].revenue += s.total;
    byDay[day].profit += s.netProfit;
    byDay[day].count += 1;
  });

  const series = Object.entries(byDay)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => (req.user.role === ROLES.SUPER_ADMIN ? { date, ...v } : { date, revenue: v.revenue, count: v.count }));

  return success(res, series);
});

module.exports = { getOverview, getTrend };
