const { db } = require('../config/firebase');
const { COLLECTIONS } = require('../config/constants');
const { success } = require('../utils/response');
const { asyncHandler } = require('../middleware/errorHandler');

// GET /api/notifications — merges role-broadcast notifications (targetRoles
// array-contains this role) with ones aimed specifically at this user
// (targetUserId == uid), since Firestore can't OR these in one query.
const listNotifications = asyncHandler(async (req, res) => {
  const [byRoleSnap, byUserSnap] = await Promise.all([
    db.collection(COLLECTIONS.NOTIFICATIONS).where('targetRoles', 'array-contains', req.user.role).get(),
    db.collection(COLLECTIONS.NOTIFICATIONS).where('targetUserId', '==', req.user.uid).get(),
  ]);

  const seen = new Set();
  const combined = [];
  [...byRoleSnap.docs, ...byUserSnap.docs].forEach((d) => {
    if (seen.has(d.id)) return;
    seen.add(d.id);
    combined.push({ id: d.id, ...d.data() });
  });

  combined.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return success(res, combined.slice(0, 50));
});

const markRead = asyncHandler(async (req, res) => {
  await db.collection(COLLECTIONS.NOTIFICATIONS).doc(req.params.id).update({ read: true });
  return success(res, null, 'Marked as read');
});

module.exports = { listNotifications, markRead };
