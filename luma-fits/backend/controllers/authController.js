const { auth, db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');
const { issueOtp, verifyOtp } = require('../utils/otp');

// POST /api/auth/create-user  (super_admin only)
// Creates a Firebase Auth user + matching Firestore profile in one step.
const createUser = asyncHandler(async (req, res) => {
  const { email, password, fullName, role, branchId, phone, commissionProfile } = req.body;

  if (!email || !password || !fullName || !role) {
    return failure(res, 'email, password, fullName and role are required', 400);
  }
  if (!Object.values(ROLES).includes(role)) {
    return failure(res, 'Invalid role', 400);
  }
  if (role !== ROLES.SUPER_ADMIN && !branchId) {
    return failure(res, 'branchId is required for non-super-admin users', 400);
  }

  let userRecord;
  try {
    userRecord = await auth.createUser({ email, password, displayName: fullName });
  } catch (err) {
    const messages = {
      'auth/email-already-exists': 'An account with this email already exists.',
      'auth/invalid-email': 'Please enter a valid email address.',
      'auth/invalid-password': 'Password must be a string with at least 6 characters.',
      'auth/weak-password': 'Password is too weak — please use at least 6 characters.',
      'auth/invalid-display-name': 'Please enter a valid full name.',
    };
    return failure(res, messages[err.code] || `Could not create account: ${err.message}`, 400);
  }

  const profile = {
    fullName,
    email,
    phone: phone || null,
    role,
    branchId: role === ROLES.SUPER_ADMIN ? null : branchId,
    disabled: false,
    mustChangePassword: true,
    bankName: null,
    accountNumber: null,
    accountName: null,
    createdAt: new Date().toISOString(),
  };

  try {
    await db.collection(COLLECTIONS.USERS).doc(userRecord.uid).set(profile);
    await auth.setCustomUserClaims(userRecord.uid, { role });
  } catch (err) {
    // Roll back the Auth account so we don't leave an orphaned login with no profile.
    await auth.deleteUser(userRecord.uid).catch(() => {});
    throw err;
  }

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

// PATCH /api/auth/me  — phone can update freely; bank fields require a verified OTP.
const updateOwnProfile = asyncHandler(async (req, res) => {
  const bankFields = ['bankName', 'accountNumber', 'accountName'];
  const isBankUpdate = bankFields.some((f) => req.body[f] !== undefined);

  if (isBankUpdate) {
    const { otp } = req.body;
    if (!otp) return failure(res, 'A verification code is required to update bank details', 400);
    await verifyOtp(req.user.uid, 'bank_update', otp);
  }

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

  if (isBankUpdate) {
    await logActivity({
      userId: req.user.uid, userName: req.user.fullName, action: 'UPDATE_BANK_DETAILS', entity: 'user', entityId: req.user.uid,
    });
  }

  return success(res, updates, 'Profile updated');
});

// POST /api/auth/request-otp  { purpose: 'bank_update' }
const requestOtp = asyncHandler(async (req, res) => {
  const { purpose } = req.body;
  if (!['bank_update'].includes(purpose)) return failure(res, 'Invalid OTP purpose', 400);
  await issueOtp(req.user.uid, req.user.email, purpose);
  return success(res, null, `A verification code has been sent to ${req.user.email}`);
});

// PATCH /api/auth/clear-password-flag  — called after a forced first-login password change
const clearPasswordFlag = asyncHandler(async (req, res) => {
  await db.collection(COLLECTIONS.USERS).doc(req.user.uid).update({ mustChangePassword: false });
  return success(res, null, 'Password updated');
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

// PATCH /api/auth/users/:uid/commission-profile  (super_admin only)
const setCommissionProfile = asyncHandler(async (req, res) => {
  const { uid } = req.params;
  const { type, value } = req.body;
  if (!['percentage', 'fixed'].includes(type)) {
    return failure(res, 'type must be "percentage" or "fixed"', 400);
  }
  if (value == null || Number(value) < 0) {
    return failure(res, 'A valid non-negative value is required', 400);
  }

  const userDoc = await db.collection(COLLECTIONS.USERS).doc(uid).get();
  if (!userDoc.exists) return failure(res, 'User not found', 404);
  if (userDoc.data().role !== ROLES.SALESPERSON) {
    return failure(res, 'Commission profiles can only be set for salespeople', 400);
  }

  const commissionProfile = { type, value: Number(value) };
  await db.collection(COLLECTIONS.USERS).doc(uid).update({ commissionProfile });

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'SET_COMMISSION_PROFILE',
    entity: 'user', entityId: uid, details: commissionProfile,
  });

  return success(res, commissionProfile, 'Commission profile updated');
});

module.exports = {
  createUser, getProfile, updateOwnProfile, toggleUserDisabled, listUsers,
  requestOtp, clearPasswordFlag, setCommissionProfile,
};
