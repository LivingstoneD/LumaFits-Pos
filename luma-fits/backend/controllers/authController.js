const { auth, db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');

// POST /api/auth/create-user  (super_admin only)
// Creates a Firebase Auth user + matching Firestore profile in one step.
const createUser = asyncHandler(async (req, res) => {
  const { email, password, fullName, role, branchId, phone } = req.body;

  if (!email || !password || !fullName || !role) {
    return failure(res, 'email, password, fullName and role are required', 400);
  }
  if (!Object.values(ROLES).includes(role)) {
    return failure(res, 'Invalid role', 400);
  }
  if (role !== ROLES.SUPER_ADMIN && !branchId) {
    return failure(res, 'branchId is required for non-super-admin users', 400);
  }

  const userRecord = await auth.createUser({ email, password, displayName: fullName });

  const profile = {
    fullName,
    email,
    phone: phone || null,
    role,
    branchId: role === ROLES.SUPER_ADMIN ? null : branchId,
    disabled: false,
    bankName: null,
    accountNumber: null,
    accountName: null,
    createdAt: new Date().toISOString(),
  };

  await db.collection(COLLECTIONS.USERS).doc(userRecord.uid).set(profile);
  await auth.setCustomUserClaims(userRecord.uid, { role });

  await logActivity({
    userId: req.user.uid,
    userName: req.user.fullName,
    action: 'CREATE_USER',
    entity: 'user',
    entityId: userRecord.uid,
    details: { email, role, branchId },
  });

  return success(res, { uid: userRecord.uid, ...profile }, 'User created', 201);
});

// GET /api/auth/me
const getProfile = asyncHandler(async (req, res) => {
  const doc = await db.collection(COLLECTIONS.USERS).doc(req.user.uid).get();
  if (!doc.exists) return failure(res, 'Profile not found', 404);
  return success(res, { uid: doc.id, ...doc.data() });
});

// PATCH /api/auth/me  — salesperson updating own bank details, everyone updating own phone etc.
const updateOwnProfile = asyncHandler(async (req, res) => {
  const allowedFields = ['phone', 'bankName', 'accountNumber', 'accountName'];
  const updates = {};
  for (const field of allowedFields) {
    if (req.body[field] !== undefined) updates[field] = req.body[field];
  }
  if (Object.keys(updates).length === 0) {
    return failure(res, 'No valid fields to update', 400);
  }
  updates.updatedAt = new Date().toISOString();
  await db.collection(COLLECTIONS.USERS).doc(req.user.uid).update(updates);
  return success(res, updates, 'Profile updated');
});

// PATCH /api/auth/users/:uid/disable  (super_admin only)
const toggleUserDisabled = asyncHandler(async (req, res) => {
  const { uid } = req.params;
  const { disabled } = req.body;
  await db.collection(COLLECTIONS.USERS).doc(uid).update({ disabled: !!disabled });
  await auth.updateUser(uid, { disabled: !!disabled });
  await logActivity({
    userId: req.user.uid,
    userName: req.user.fullName,
    action: disabled ? 'DISABLE_USER' : 'ENABLE_USER',
    entity: 'user',
    entityId: uid,
  });
  return success(res, null, `User ${disabled ? 'disabled' : 'enabled'}`);
});

// GET /api/auth/users  (super_admin, manager for own branch)
const listUsers = asyncHandler(async (req, res) => {
  let query = db.collection(COLLECTIONS.USERS);
  if (req.user.role !== ROLES.SUPER_ADMIN) {
    query = query.where('branchId', '==', req.user.branchId);
  }
  const snap = await query.get();
  const users = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  return success(res, users);
});

module.exports = { createUser, getProfile, updateOwnProfile, toggleUserDisabled, listUsers };
