const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');

const createBranch = asyncHandler(async (req, res) => {
  const { name, address, phone, code } = req.body;
  if (typeof name !== 'string' || !name.trim()) {
    return failure(res, 'Branch name is required', 400);
  }

  const branch = {
    name: name.trim(),
    code: typeof code === 'string' && code.trim() ? code.trim().toUpperCase() : null,
    address: typeof address === 'string' && address.trim() ? address.trim() : null,
    phone: typeof phone === 'string' && phone.trim() ? phone.trim() : null,
    active: true,
    createdAt: new Date().toISOString(),
  };
  const ref = await db.collection(COLLECTIONS.BRANCHES).add(branch);
  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'CREATE_BRANCH',
    entity: 'branch', entityId: ref.id, details: { name: branch.name, code: branch.code },
  });
  return success(res, { id: ref.id, ...branch }, 'Branch created', 201);
});

const listBranches = asyncHandler(async (req, res) => {
  if (req.user.role !== ROLES.SUPER_ADMIN) {
    if (!req.user.branchId) return failure(res, 'Your account must be assigned to a branch', 403);
    const branchDoc = await db.collection(COLLECTIONS.BRANCHES).doc(req.user.branchId).get();
    if (!branchDoc.exists || branchDoc.data().active === false) return success(res, []);
    return success(res, [{ id: branchDoc.id, ...branchDoc.data() }]);
  }
  const snap = await db.collection(COLLECTIONS.BRANCHES).where('active', '==', true).get();
  return success(res, snap.docs.map((d) => ({ id: d.id, ...d.data() })));
});

// POST /api/branches/transfer-stock
// Super admins specify fromBranchId; a manager can transfer only FROM their own branch.
const transferStock = asyncHandler(async (req, res) => {
  const { productId, toBranchId } = req.body;
  const quantity = Number(req.body.quantity);
  const fromBranchId = req.user.role === ROLES.SUPER_ADMIN ? req.body.fromBranchId : req.user.branchId;

  if (typeof productId !== 'string' || !productId.trim() ||
      typeof toBranchId !== 'string' || !toBranchId.trim() ||
      typeof fromBranchId !== 'string' || !fromBranchId.trim() ||
      !Number.isSafeInteger(quantity) || quantity <= 0) {
    return failure(res, 'productId, source/destination branch IDs, and a positive whole-number quantity are required', 400);
  }
  if (fromBranchId === toBranchId) {
    return failure(res, 'Source and destination branches must be different', 400);
  }

  const sourceRef = db.collection(COLLECTIONS.PRODUCTS).doc(productId);
  const fromBranchRef = db.collection(COLLECTIONS.BRANCHES).doc(fromBranchId);
  const toBranchRef = db.collection(COLLECTIONS.BRANCHES).doc(toBranchId);
  const now = new Date().toISOString();
  let transferResult;

  await db.runTransaction(async (tx) => {
    // Complete all reads before staging any writes in this Firestore transaction.
    const [sourceDoc, fromBranchDoc, toBranchDoc] = await Promise.all([
      tx.get(sourceRef), tx.get(fromBranchRef), tx.get(toBranchRef),
    ]);
    if (!sourceDoc.exists) throw Object.assign(new Error('Product not found'), { statusCode: 404 });
    if (!fromBranchDoc.exists || fromBranchDoc.data().active === false) {
      throw Object.assign(new Error('Source branch does not exist or is inactive'), { statusCode: 400 });
    }
    if (!toBranchDoc.exists || toBranchDoc.data().active === false) {
      throw Object.assign(new Error('Destination branch does not exist or is inactive'), { statusCode: 400 });
    }

    const source = sourceDoc.data();
    if (source.branchId !== fromBranchId) {
      throw Object.assign(new Error('The selected product does not belong to the source branch'), { statusCode: 403 });
    }
    if (req.user.role !== ROLES.SUPER_ADMIN && source.branchId !== req.user.branchId) {
      throw Object.assign(new Error('You cannot transfer stock from another branch'), { statusCode: 403 });
    }
    const sourceQuantity = Number(source.quantity);
    if (!Number.isSafeInteger(sourceQuantity) || sourceQuantity < quantity) {
      throw Object.assign(new Error('Insufficient or invalid source stock'), { statusCode: 400 });
    }
    if (source.active === false) {
      throw Object.assign(new Error('Inactive products cannot be transferred'), { statusCode: 400 });
    }

    const destinationQuery = db.collection(COLLECTIONS.PRODUCTS)
      .where('sku', '==', source.sku)
      .where('branchId', '==', toBranchId)
      .where('active', '==', true)
      .limit(1);
    const destinationSnap = await tx.get(destinationQuery);
    const destinationDoc = destinationSnap.empty ? null : destinationSnap.docs[0];
    if (destinationDoc && !Number.isSafeInteger(Number(destinationDoc.data().quantity))) {
      throw Object.assign(new Error('Destination product has invalid stock data'), { statusCode: 400 });
    }

    tx.update(sourceRef, { quantity: sourceQuantity - quantity, updatedAt: now });
    let destinationProductId;
    if (destinationDoc) {
      destinationProductId = destinationDoc.id;
      tx.update(destinationDoc.ref, {
        quantity: Number(destinationDoc.data().quantity) + quantity,
        updatedAt: now,
      });
    } else {
      const newDestinationRef = db.collection(COLLECTIONS.PRODUCTS).doc();
      destinationProductId = newDestinationRef.id;
      tx.set(newDestinationRef, {
        ...source,
        quantity,
        branchId: toBranchId,
        createdAt: now,
        updatedAt: now,
        createdBy: req.user.uid,
      });
    }

    const transferId = db.collection(COLLECTIONS.INVENTORY_LOGS).doc().id;
    tx.set(db.collection(COLLECTIONS.INVENTORY_LOGS).doc(), {
      transferId,
      productId: sourceDoc.id,
      type: 'transfer_out',
      quantity,
      reason: `Stock transfer to branch ${toBranchId}`,
      userId: req.user.uid,
      branchId: fromBranchId,
      relatedBranchId: toBranchId,
      createdAt: now,
    });
    tx.set(db.collection(COLLECTIONS.INVENTORY_LOGS).doc(), {
      transferId,
      productId: destinationProductId,
      type: 'transfer_in',
      quantity,
      reason: `Stock transfer from branch ${fromBranchId}`,
      userId: req.user.uid,
      branchId: toBranchId,
      relatedBranchId: fromBranchId,
      createdAt: now,
    });
    transferResult = { transferId, productId: sourceDoc.id, destinationProductId, fromBranchId, toBranchId, quantity };
  });

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'TRANSFER_STOCK',
    entity: 'inventory_transfer', entityId: transferResult.transferId,
    branchId: fromBranchId, details: transferResult,
  });
  return success(res, transferResult, 'Stock transferred');
});

module.exports = { createBranch, listBranches, transferStock };
