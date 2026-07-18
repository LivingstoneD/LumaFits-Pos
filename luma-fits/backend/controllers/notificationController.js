const { db } = require('../config/firebase');
const { COLLECTIONS } = require('../config/constants');
const { success } = require('../utils/response');
const { asyncHandler } = require('../middleware/errorHandler');

// GET /api/notifications — notifications targeted at the caller's role, most recent first
const listNotifications = asyncHandler(async (req, res) => {
  const snap = await db.collection(COLLECTIONS.NOTIFICATIONS)
    .where('targetRoles', 'array-contains', req.user.role)
    .orderBy('createdAt', 'desc')
    .limit(50)
    .get();
  return success(res, snap.docs.map((d) => ({ id: d.id, ...d.data() })));
});

const markRead = asyncHandler(async (req, res) => {
  await db.collection(COLLECTIONS.NOTIFICATIONS).doc(req.params.id).update({ read: true });
  return success(res, null, 'Marked as read');
});

module.exports = { listNotifications, markRead };
