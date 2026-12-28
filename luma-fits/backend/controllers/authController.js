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
  // Owner identity is provisioned out-of-band using OWNER_UID. Never create an owner
  // or another super_admin through the staff-management form/API.
  if (role === ROLES.SUPER_ADMIN) {
    return failure(res, 'Super Admin accounts cannot be created from staff management. The owner account is configured separately.', 403);
  }
  if (typeof email !== 'string' || !email.trim() || typeof fullName !== 'string' || !fullName.trim()) {
    return failure(res, 'A valid email and full name are required', 400);
  }
  if (typeof password !== 'string' || password.length < 8) {
    return failure(res, 'Password must be at least 8 characters long', 400);
  }
  if (role !== ROLES.SUPER_ADMIN && !branchId) {
    return failure(res, 'branchId is required for non-super-admin users', 400);
  }
  if (role !== ROLES.SUPER_ADMIN) {
    const branchDoc = await db.collection(COLLECTIONS.BRANCHES).doc(branchId).get();
    if (!branchDoc.exists || branchDoc.data().active === false) return failure(res, 'Selected branch does not exist or is inactive', 400);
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
    branchId,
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
  return success(res, {
    uid: doc.id,
    ...doc.data(),
    isOwner: Boolean(process.env.OWNER_UID && req.user.uid === process.env.OWNER_UID.trim()),
  });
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

// PATCH /api/auth/complete-password-change { password }
// Change the Firebase Auth password server-side before clearing the enforcement flag.
// The middleware permits this endpoint (and GET /me) while mustChangePassword is true.
const completePasswordChange = asyncHandler(async (req, res) => {
  if (!req.user.mustChangePassword) {
    return failure(res, 'A forced password change is not pending for this account', 409);
  }
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (password.length < 8 || password.length > 128) {
    return failure(res, 'Password must be between 8 and 128 characters', 400);
  }

  try {
    await auth.updateUser(req.user.uid, { password });
  } catch (err) {
    const message = err.code === 'auth/weak-password'
      ? 'Please choose a stronger password'
      : 'Could not update the password. Please try again.';
    return failure(res, message, 400);
  }

  await db.collection(COLLECTIONS.USERS).doc(req.user.uid).update({
    mustChangePassword: false,
    passwordChangedAt: new Date().toISOString(),
  });
  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'COMPLETE_FIRST_LOGIN_PASSWORD_CHANGE',
    entity: 'user', entityId: req.user.uid,
  });
  return success(res, null, 'Password updated');
});

// PATCH /api/auth/users/:uid/disable  (super_admin only)
const toggleUserDisabled = asyncHandler(async (req, res) => {
  const { uid } = req.params;
  const disabled = req.body.disabled;
  if (typeof disabled !== 'boolean') return failure(res, 'disabled must be a boolean', 400);
  if (uid === req.user.uid && disabled) return failure(res, 'You cannot disable your own account', 400);
  const profileRef = db.collection(COLLECTIONS.USERS).doc(uid);
  const profileDoc = await profileRef.get();
  if (!profileDoc.exists) return failure(res, 'User not found', 404);
  await profileRef.update({ disabled });
  await auth.updateUser(uid, { disabled });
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
    if (!req.user.branchId) return failure(res, 'Your account must be assigned to a branch', 403);
    query = query.where('branchId', '==', req.user.branchId);
  }
  const snap = await query.get();
  let users = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  // Branch managers do not need employees' bank account details for staff management.
  if (req.user.role !== ROLES.SUPER_ADMIN) {
    users = users.map(({ bankName, accountNumber, accountName, ...user }) => user);
  }
  return success(res, users);
});

// PATCH /api/auth/users/:uid/commission-profile  (super_admin only)
const setCommissionProfile = asyncHandler(async (req, res) => {
  const { uid } = req.params;
  const { type, value } = req.body;
  if (!['percentage', 'fixed'].includes(type)) {
    return failure(res, 'type must be "percentage" or "fixed"', 400);
  }
  if (value == null || !Number.isFinite(Number(value)) || Number(value) < 0) {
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
  requestOtp, completePasswordChange, setCommissionProfile,
};
