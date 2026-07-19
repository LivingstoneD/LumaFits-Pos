const { db } = require('../config/firebase');
const { COLLECTIONS } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler } = require('../middleware/errorHandler');

const createCustomer = asyncHandler(async (req, res) => {
  const { fullName, phone, whatsapp, email, address, gender, birthday, measurements, preferences, notes } = req.body;
  if (!fullName || !phone) return failure(res, 'fullName and phone are required', 400);

  const customer = {
    fullName, phone,
    whatsapp: whatsapp || phone,
    email: email || null,
    address: address || null,
    gender: gender || null,
    birthday: birthday || null,
    measurements: measurements || { shirtSize: null, trouserSize: null, shoeSize: null },
    preferences: preferences || { favouriteColours: [], favouriteCategories: [] },
    notes: notes || '',
    totalSpent: 0,
    loyaltyPoints: 0,
    branchId: req.user.branchId,
    createdAt: new Date().toISOString(),
  };
  const ref = await db.collection(COLLECTIONS.CUSTOMERS).add(customer);
  return success(res, { id: ref.id, ...customer }, 'Customer created', 201);
});

// GET /api/customers?search=&size=
const listCustomers = asyncHandler(async (req, res) => {
  const snap = await db.collection(COLLECTIONS.CUSTOMERS).get();
  let customers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  const search = (req.query.search || '').toLowerCase().trim();
  if (search) {
    customers = customers.filter((c) =>
      c.fullName.toLowerCase().includes(search) || c.phone.includes(search));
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

  const salesSnap = await db.collection(COLLECTIONS.SALES)
    .where('customerId', '==', req.params.id).get();
  const purchaseHistory = salesSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  return success(res, {
    id: doc.id,
    ...doc.data(),
    purchaseHistory,
  });
});

const updateCustomer = asyncHandler(async (req, res) => {
  const ref = db.collection(COLLECTIONS.CUSTOMERS).doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return failure(res, 'Customer not found', 404);

  const editable = ['fullName', 'phone', 'whatsapp', 'email', 'address', 'gender',
    'birthday', 'measurements', 'preferences', 'notes'];
  const updates = { updatedAt: new Date().toISOString() };
  for (const field of editable) {
    if (req.body[field] !== undefined) updates[field] = req.body[field];
  }
  await ref.update(updates);
  return success(res, updates, 'Customer updated');
});

// POST /api/customers/:id/redeem  { points }
const redeemPoints = asyncHandler(async (req, res) => {
  const { points } = req.body;
  const ref = db.collection(COLLECTIONS.CUSTOMERS).doc(req.params.id);

  await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw Object.assign(new Error('Customer not found'), { statusCode: 404 });
    const current = doc.data().loyaltyPoints || 0;
    if (current < points) throw Object.assign(new Error('Insufficient loyalty points'), { statusCode: 400 });
    tx.update(ref, { loyaltyPoints: current - points });
  });

  await db.collection(COLLECTIONS.LOYALTY_TRANSACTIONS).add({
    customerId: req.params.id, points, type: 'redeemed', createdAt: new Date().toISOString(),
  });

  return success(res, null, 'Points redeemed');
});

module.exports = { createCustomer, listCustomers, getCustomer, updateCustomer, redeemPoints };
