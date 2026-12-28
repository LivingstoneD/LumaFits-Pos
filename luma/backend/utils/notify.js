const { db } = require('../config/firebase');
const { COLLECTIONS } = require('../config/constants');

// Best-effort notification creation — never throws, so a notification failure
// can never break the actual business operation that triggered it.

async function notifyRoles(roles, type, message) {
  try {
    await db.collection(COLLECTIONS.NOTIFICATIONS).add({
      type, message, targetRoles: roles, targetUserId: null, read: false, createdAt: new Date().toISOString(),
    });
  } catch (err) { console.error('[NOTIFY ROLES FAILED]', err.message); }
}

async function notifyUser(userId, type, message) {
  try {
    await db.collection(COLLECTIONS.NOTIFICATIONS).add({
      type, message, targetRoles: [], targetUserId: userId, read: false, createdAt: new Date().toISOString(),
    });
  } catch (err) { console.error('[NOTIFY USER FAILED]', err.message); }
}

module.exports = { notifyRoles, notifyUser };
