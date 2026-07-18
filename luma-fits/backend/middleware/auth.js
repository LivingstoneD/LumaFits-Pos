const { auth, db } = require('../config/firebase');
const { COLLECTIONS } = require('../config/constants');
const { failure } = require('../utils/response');

/**
 * Verifies the Firebase ID token sent as "Authorization: Bearer <token>".
 * On success attaches { uid, email, role, branchId, ...profile } to req.user.
 * The role/branch come from the Firestore user profile (not just custom claims)
 * so that revoking/changing a role takes effect without forcing a token refresh
 * on the client to be trusted blindly.
 */
async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.split('Bearer ')[1] : null;

    if (!token) {
      return failure(res, 'Authentication required', 401);
    }

    const decoded = await auth.verifyIdToken(token, true); // checkRevoked = true

    const userDoc = await db.collection(COLLECTIONS.USERS).doc(decoded.uid).get();
    if (!userDoc.exists) {
      return failure(res, 'User profile not found', 403);
    }

    const profile = userDoc.data();

    if (profile.disabled) {
      return failure(res, 'This account has been disabled', 403);
    }

    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      role: profile.role,
      branchId: profile.branchId || null,
      fullName: profile.fullName || '',
    };

    next();
  } catch (err) {
    // Logged server-side only — never expose internal verification details to the client.
    console.error('[AUTH VERIFY FAILED]', err.code || err.message);
    return failure(res, 'Invalid or expired session', 401);
  }
}

/**
 * Restrict a route to one or more roles, e.g. requireRole('super_admin', 'manager')
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return failure(res, 'Authentication required', 401);
    }
    if (!allowedRoles.includes(req.user.role)) {
      return failure(res, 'You do not have permission to perform this action', 403);
    }
    next();
  };
}

/**
 * Ensures a manager/salesperson/accountant only touches data belonging to
 * their own branch, unless they are super_admin (who can specify any branchId).
 * Expects the target branchId to be resolvable from req.params, req.query or req.body.
 */
function scopeToOwnBranch(req, res, next) {
  if (req.user.role === 'super_admin') return next();

  const requestedBranch = req.params.branchId || req.query.branchId || req.body.branchId;
  if (requestedBranch && requestedBranch !== req.user.branchId) {
    return failure(res, 'You cannot access data outside your branch', 403);
  }
  // Force branchId to the user's own branch for writes
  if (req.body && typeof req.body === 'object') {
    req.body.branchId = req.user.branchId;
  }
  next();
}

module.exports = { authenticate, requireRole, scopeToOwnBranch };
