const { db } = require('../config/firebase');
const { COLLECTIONS } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler } = require('../middleware/errorHandler');

const createBranch = asyncHandler(async (req, res) => {
  const { name, address, phone } = req.body;
  if (!name) return failure(res, 'Branch name is required', 400);
  const branch = { name, address: address || null, phone: phone || null, active: true, createdAt: new Date().toISOString() };
  const ref = await db.collection(COLLECTIONS.BRANCHES).add(branch);
  return success(res, { id: ref.id, ...branch }, 'Branch created', 201);
});

const listBranches = asyncHandler(async (req, res) => {
  const snap = await db.collection(COLLECTIONS.BRANCHES).where('active', '==', true).get();
  return success(res, snap.docs.map((d) => ({ id: d.id, ...d.data() })));
});

// POST /api/branches/transfer-stock  { productId, fromBranchId, toBranchId, quantity }
const transferStock = asyncHandler(async (req, res) => {
  const { productId, toBranchId, quantity } = req.body;
  if (!productId || !toBranchId || !quantity || quantity <= 0) {
    return failure(res, 'productId, toBranchId and a positive quantity are required', 400);
  }

  const sourceRef = db.collection(COLLECTIONS.PRODUCTS).doc(productId);

  await db.runTransaction(async (tx) => {
    const sourceDoc = await tx.get(sourceRef);
    if (!sourceDoc.exists) throw Object.assign(new Error('Product not found'), { statusCode: 404 });
    const source = sourceDoc.data();
    if (source.quantity < quantity) throw Object.assign(new Error('Insufficient stock to transfer'), { statusCode: 400 });

    // Find or create the matching product record at the destination branch (matched by SKU)
    const destSnap = await db.collection(COLLECTIONS.PRODUCTS)
      .where('sku', '==', source.sku).where('branchId', '==', toBranchId).limit(1).get();

    tx.update(sourceRef, { quantity: source.quantity - quantity, updatedAt: new Date().toISOString() });

    if (!destSnap.empty) {
      const destRef = destSnap.docs[0].ref;
      tx.update(destRef, { quantity: destSnap.docs[0].data().quantity + quantity, updatedAt: new Date().toISOString() });
    } else {
      const newRef = db.collection(COLLECTIONS.PRODUCTS).doc();
      tx.set(newRef, { ...source, quantity, branchId: toBranchId, createdAt: new Date().toISOString() });
    }
  });

  return success(res, null, 'Stock transferred');
});

module.exports = { createBranch, listBranches, transferStock };
