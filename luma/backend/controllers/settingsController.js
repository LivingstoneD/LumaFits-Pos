const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');

const STORE_DOC_ID = 'store';

// GET /api/settings/store — any authenticated user can read (needed to show
// transfer-payment bank details and receipt branding at checkout)
const getStoreSettings = asyncHandler(async (req, res) => {
  const doc = await db.collection(COLLECTIONS.SETTINGS).doc(STORE_DOC_ID).get();
  if (!doc.exists) {
    return success(res, {
      storeName: 'Luma Fits', storeAddress: '', logoUrl: null,
      bankName: '', accountNumber: '', accountName: '',
    });
  }
  return success(res, doc.data());
});

// PATCH /api/settings/store  (super_admin, accountant)
const updateStoreSettings = asyncHandler(async (req, res) => {
  const editable = ['storeName', 'storeAddress', 'logoUrl', 'bankName', 'accountNumber', 'accountName'];
  const updates = { updatedAt: new Date().toISOString() };
  for (const field of editable) {
    if (req.body[field] !== undefined) updates[field] = req.body[field];
  }
  if (Object.keys(updates).length === 1) return failure(res, 'No valid fields to update', 400);

  await db.collection(COLLECTIONS.SETTINGS).doc(STORE_DOC_ID).set(updates, { merge: true });

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'UPDATE_STORE_SETTINGS', entity: 'settings',
  });

  return success(res, updates, 'Store settings updated');
});

module.exports = { getStoreSettings, updateStoreSettings };
