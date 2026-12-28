const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler } = require('../middleware/errorHandler');

function canAccessCustomer(user, customer) {
  // Customers without a branch are treated as shared/company-wide records.
  return user.role === ROLES.SUPER_ADMIN || (!!user.branchId && (!customer.branchId || customer.branchId === user.branchId));
}

const createCustomer = asyncHandler(async (req, res) => {
  const { fullName, phone, whatsapp, email, address, gender, birthday, measurements, preferences, notes, branchId } = req.body;
  if (typeof fullName !== 'string' || !fullName.trim() || typeof phone !== 'string' || !phone.trim()) {
    return failure(res, 'fullName and phone are required', 400);
  }

  const targetBranch = req.user.role === ROLES.SUPER_ADMIN ? (branchId || null) : req.user.branchId;
  if (req.user.role !== ROLES.SUPER_ADMIN && !targetBranch) {
    return failure(res, 'Your account must be assigned to a branch', 403);
  }
  if (targetBranch) {
    const branchDoc = await db.collection(COLLECTIONS.BRANCHES).doc(targetBranch).get();
    if (!branchDoc.exists || branchDoc.data().active === false) return failure(res, 'Selected branch does not exist or is inactive', 400);
  }

  const customer = {
    fullName: fullName.trim(), phone: phone.trim(),
    whatsapp: typeof whatsapp === 'string' && whatsapp.trim() ? whatsapp.trim() : phone.trim(),
    email: email || null,
    address: address || null,
    gender: gender || null,
    birthday: birthday || null,
    measurements: measurements || { shirtSize: null, trouserSize: null, shoeSize: null },
    preferences: preferences || { favouriteColours: [], favouriteCategories: [] },
    notes: notes || '',
    totalSpent: 0,
    loyaltyPoints: 0,
    branchId: targetBranch,
    createdAt: new Date().toISOString(),
  };
  const ref = await db.collection(COLLECTIONS.CUSTOMERS).add(customer);
  return success(res, { id: ref.id, ...customer }, 'Customer created', 201);
});

// GET /api/customers?search=&size=
const listCustomers = asyncHandler(async (req, res) => {
  let snapshots;
  if (req.user.role === ROLES.SUPER_ADMIN) {
    const query = req.query.branchId
      ? db.collection(COLLECTIONS.CUSTOMERS).where('branchId', '==', req.query.branchId).get()
      : db.collection(COLLECTIONS.CUSTOMERS).get();
    snapshots = [await query];
  } else {
    if (!req.user.branchId) return failure(res, 'Your account must be assigned to a branch', 403);
    snapshots = await Promise.all([
      db.collection(COLLECTIONS.CUSTOMERS).where('branchId', '==', req.user.branchId).get(),
      db.collection(COLLECTIONS.CUSTOMERS).where('branchId', '==', null).get(),
    ]);
  }
  const seen = new Set();
  let customers = snapshots.flatMap((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    .filter((customer) => !seen.has(customer.id) && seen.add(customer.id));

  const search = (req.query.search || '').toLowerCase().trim();
  if (search) {
    customers = customers.filter((c) =>
      String(c.fullName || '').toLowerCase().includes(search) || String(c.phone || '').includes(search));
  }
  const size = req.query.size;
  if (size) {
    customers = customers.filter((c) =>
      c.measurements?.shirtSize === size || c.measurements?.trouserSize === size || c.measurements?.shoeSize === size);
  }
  return success(res, customers);
});

const getCustomer = asyncHandler(async (req, res) => {
  const doc = await db.collection(COLLECTIONS.CUSTOMERS).doc(req.params.id).get();
  if (!doc.exists) return failure(res, 'Customer not found', 404);
  const customer = doc.data();
  if (!canAccessCustomer(req.user, customer)) return failure(res, 'You cannot access customers outside your branch', 403);

  const salesSnap = await db.collection(COLLECTIONS.SALES).where('customerId', '==', req.params.id).get();
  let purchaseHistory = salesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (req.user.role !== ROLES.SUPER_ADMIN && req.user.branchId) {
    purchaseHistory = purchaseHistory.filter((sale) => sale.branchId === req.user.branchId);
  }
  purchaseHistory.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  return success(res, { id: doc.id, ...customer, purchaseHistory });
});

const updateCustomer = asyncHandler(async (req, res) => {
  const ref = db.collection(COLLECTIONS.CUSTOMERS).doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return failure(res, 'Customer not found', 404);
  if (!canAccessCustomer(req.user, doc.data())) return failure(res, 'You cannot update customers outside your branch', 403);

  const editable = ['fullName', 'phone', 'whatsapp', 'email', 'address', 'gender', 'birthday', 'measurements', 'preferences', 'notes'];
  const updates = { updatedAt: new Date().toISOString() };
  for (const field of editable) {
    if (req.body[field] !== undefined) updates[field] = req.body[field];
  }
  if (updates.fullName !== undefined && (typeof updates.fullName !== 'string' || !updates.fullName.trim())) {
    return failure(res, 'fullName must be non-empty text', 400);
  }
  if (updates.phone !== undefined && (typeof updates.phone !== 'string' || !updates.phone.trim())) {
    return failure(res, 'phone must be non-empty text', 400);
  }
  await ref.update(updates);
  return success(res, updates, 'Customer updated');
});

// POST /api/customers/:id/redeem { points }
const redeemPoints = asyncHandler(async (req, res) => {
  const points = Number(req.body.points);
  if (!Number.isSafeInteger(points) || points <= 0) return failure(res, 'points must be a positive whole number', 400);
  const ref = db.collection(COLLECTIONS.CUSTOMERS).doc(req.params.id);
  const ledgerRef = db.collection(COLLECTIONS.LOYALTY_TRANSACTIONS).doc();

  await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw Object.assign(new Error('Customer not found'), { statusCode: 404 });
    const customer = doc.data();
    if (!canAccessCustomer(req.user, customer)) throw Object.assign(new Error('You cannot redeem points for a customer outside your branch'), { statusCode: 403 });
    const current = Number(customer.loyaltyPoints) || 0;
    if (current < points) throw Object.assign(new Error('Insufficient loyalty points'), { statusCode: 400 });
    tx.update(ref, { loyaltyPoints: current - points, updatedAt: new Date().toISOString() });
    tx.create(ledgerRef, {
      customerId: req.params.id, points, type: 'redeemed', branchId: customer.branchId || req.user.branchId || null,
      userId: req.user.uid, createdAt: new Date().toISOString(),
    });
  });

  return success(res, null, 'Points redeemed');
});

module.exports = { createCustomer, listCustomers, getCustomer, updateCustomer, redeemPoints };
