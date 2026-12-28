const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler } = require('../middleware/errorHandler');

// GET /api/notifications — merges role-broadcast and user-targeted notifications.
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
    const notification = { id: d.id, ...d.data() };
    if (req.user.role !== ROLES.SUPER_ADMIN && notification.branchId && notification.branchId !== req.user.branchId) return;
    combined.push(notification);
  });

  combined.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return success(res, combined.slice(0, 50));
});

const markRead = asyncHandler(async (req, res) => {
  const ref = db.collection(COLLECTIONS.NOTIFICATIONS).doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return failure(res, 'Notification not found', 404);
  const notification = doc.data();
  const targetedToUser = notification.targetUserId === req.user.uid;
  const targetedToRole = Array.isArray(notification.targetRoles) && notification.targetRoles.includes(req.user.role);
  if (!targetedToUser && !targetedToRole) return failure(res, 'You cannot update this notification', 403);
  if (req.user.role !== ROLES.SUPER_ADMIN && notification.branchId && notification.branchId !== req.user.branchId) {
    return failure(res, 'You cannot update notifications outside your branch', 403);
  }
  await ref.update({ read: true, readAt: new Date().toISOString(), readBy: req.user.uid });
  return success(res, null, 'Marked as read');
});

module.exports = { listNotifications, markRead };
