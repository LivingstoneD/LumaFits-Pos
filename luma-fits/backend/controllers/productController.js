const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');
const { generateSKU, generateBarcode } = require('../utils/idGenerator');
const { notifyRoles } = require('../utils/notify');

// POST /api/products  (super_admin, manager)
const createProduct = asyncHandler(async (req, res) => {
  const {
    name, category, brand, colour, size, quantity,
    costPrice, sellingPrice, supplier, purchaseDate,
    minStockLevel, imageUrl, branchId, availability,
  } = req.body;

  if (!name || !category || costPrice == null || sellingPrice == null) {
    return failure(res, 'name, category, costPrice and sellingPrice are required', 400);
  }

  let targetBranch;
  if (req.user.role === ROLES.SUPER_ADMIN) {
    if (!branchId) {
      return failure(res, 'Please select which branch this product belongs to', 400);
    }
    targetBranch = branchId;
  } else {
    targetBranch = req.user.branchId;
  }

  const sku = await generateSKU(category);
  const barcode = await generateBarcode();

  const product = {
    name,
    sku,
    barcode,
    imageUrl: imageUrl || null,
    category,
    brand: brand || null,
    colour: colour || null,
    size: size || null,
    quantity: Number(quantity) || 0,
    costPrice: Number(costPrice),
    sellingPrice: Number(sellingPrice),
    supplier: supplier || null,
    purchaseDate: purchaseDate || new Date().toISOString(),
    minStockLevel: Number(minStockLevel) || 5,
    availability: availability === 'pre_order' ? 'pre_order' : 'in_store',
    branchId: targetBranch,
    active: true,
    createdBy: req.user.uid,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const ref = await db.collection(COLLECTIONS.PRODUCTS).add(product);

  if (product.quantity > 0) {
    await db.collection(COLLECTIONS.INVENTORY_LOGS).add({
      productId: ref.id,
      type: 'stock_in',
      quantity: product.quantity,
      reason: 'Initial stock',
      userId: req.user.uid,
      branchId: targetBranch,
      createdAt: new Date().toISOString(),
    });
  }

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'CREATE_PRODUCT',
    entity: 'product', entityId: ref.id, branchId: targetBranch,
  });

  return success(res, { id: ref.id, ...product }, 'Product created', 201);
});

// GET /api/products?branchId=&category=&search=&lowStock=true
const listProducts = asyncHandler(async (req, res) => {
  const { category, lowStock } = req.query;
  let query = db.collection(COLLECTIONS.PRODUCTS).where('active', '==', true);

  const branchId = req.user.role === ROLES.SUPER_ADMIN ? req.query.branchId : req.user.branchId;
  if (branchId) query = query.where('branchId', '==', branchId);
  if (category) query = query.where('category', '==', category);

  const snap = await query.get();
  let products = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  if (lowStock === 'true') {
    products = products.filter((p) => p.quantity <= p.minStockLevel);
  }

  // Simple client-side text search across name/sku/barcode (Firestore has no full-text search natively)
  const search = (req.query.search || '').toLowerCase().trim();
  if (search) {
    products = products.filter((p) =>
      p.name.toLowerCase().includes(search) ||
      p.sku.toLowerCase().includes(search) ||
      (p.barcode || '').includes(search));
  }

  return success(res, products);
});

// GET /api/products/barcode/:barcode  (used by camera scanner)
const getByBarcode = asyncHandler(async (req, res) => {
  const snap = await db.collection(COLLECTIONS.PRODUCTS)
    .where('barcode', '==', req.params.barcode)
    .where('active', '==', true)
    .limit(1)
    .get();
  if (snap.empty) return failure(res, 'Product not found for this barcode', 404);
  const doc = snap.docs[0];
  return success(res, { id: doc.id, ...doc.data() });
});

// GET /api/products/:id
const getProduct = asyncHandler(async (req, res) => {
  const doc = await db.collection(COLLECTIONS.PRODUCTS).doc(req.params.id).get();
  if (!doc.exists) return failure(res, 'Product not found', 404);
  return success(res, { id: doc.id, ...doc.data() });
});

// PATCH /api/products/:id  (super_admin, manager)
const updateProduct = asyncHandler(async (req, res) => {
  const ref = db.collection(COLLECTIONS.PRODUCTS).doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return failure(res, 'Product not found', 404);

  const editable = ['name', 'category', 'brand', 'colour', 'size', 'costPrice',
    'sellingPrice', 'supplier', 'minStockLevel', 'imageUrl', 'availability'];
  const updates = { updatedAt: new Date().toISOString() };
  for (const field of editable) {
    if (req.body[field] !== undefined) updates[field] = req.body[field];
  }
  await ref.update(updates);
  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'UPDATE_PRODUCT',
    entity: 'product', entityId: req.params.id, branchId: doc.data().branchId, details: updates,
  });
  return success(res, updates, 'Product updated');
});

// DELETE /api/products/:id  (super_admin only) — soft delete
const deleteProduct = asyncHandler(async (req, res) => {
  const ref = db.collection(COLLECTIONS.PRODUCTS).doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return failure(res, 'Product not found', 404);
  await ref.update({ active: false, deletedAt: new Date().toISOString() });
  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'DELETE_PRODUCT',
    entity: 'product', entityId: req.params.id, branchId: doc.data().branchId,
  });
  return success(res, null, 'Product removed');
});

// POST /api/products/:id/stock  { type: 'in'|'out', quantity, reason }
const adjustStock = asyncHandler(async (req, res) => {
  const { type, quantity, reason } = req.body;
  if (!['in', 'out'].includes(type) || !quantity || quantity <= 0) {
    return failure(res, 'type must be "in" or "out" and quantity must be > 0', 400);
  }

  const ref = db.collection(COLLECTIONS.PRODUCTS).doc(req.params.id);

  const newQty = await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw Object.assign(new Error('Product not found'), { statusCode: 404 });
    const current = doc.data().quantity;
    const delta = type === 'in' ? quantity : -quantity;
    const updated = current + delta;
    if (updated < 0) throw Object.assign(new Error('Insufficient stock for this operation'), { statusCode: 400 });
    tx.update(ref, { quantity: updated, updatedAt: new Date().toISOString() });
    return updated;
  });

  await db.collection(COLLECTIONS.INVENTORY_LOGS).add({
    productId: req.params.id,
    type: type === 'in' ? 'stock_in' : 'stock_out',
    quantity,
    reason: reason || null,
    userId: req.user.uid,
    branchId: req.user.branchId,
    createdAt: new Date().toISOString(),
  });

  if (type === 'out') {
    const productDoc = await ref.get();
    const product = productDoc.data();
    if (newQty <= product.minStockLevel) {
      await notifyRoles([ROLES.SUPER_ADMIN, ROLES.MANAGER], 'low_stock',
        newQty === 0 ? `${product.name} is now out of stock` : `${product.name} is low on stock (${newQty} left)`);
    }
  }

  return success(res, { quantity: newQty }, 'Stock updated');
});

// GET /api/products/:id/history
const getProductHistory = asyncHandler(async (req, res) => {
  const snap = await db.collection(COLLECTIONS.INVENTORY_LOGS)
    .where('productId', '==', req.params.id)
    .get();
  const logs = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 100);
  return success(res, logs);
});

// GET /api/products/summary  — stock value, expected profit, margin (dashboard cards)
const getInventorySummary = asyncHandler(async (req, res) => {
  let query = db.collection(COLLECTIONS.PRODUCTS).where('active', '==', true);
  const branchId = req.user.role === ROLES.SUPER_ADMIN ? req.query.branchId : req.user.branchId;
  if (branchId) query = query.where('branchId', '==', branchId);

  const snap = await query.get();
  let stockValue = 0, expectedRevenue = 0, lowStockCount = 0, totalItems = 0;

  snap.docs.forEach((d) => {
    const p = d.data();
    stockValue += p.costPrice * p.quantity;
    expectedRevenue += p.sellingPrice * p.quantity;
    totalItems += p.quantity;
    if (p.quantity <= p.minStockLevel) lowStockCount += 1;
  });

  const expectedProfit = expectedRevenue - stockValue;
  const margin = stockValue > 0 ? ((expectedProfit / expectedRevenue) * 100).toFixed(2) : '0.00';

  const payload = {
    stockValue, expectedRevenue, expectedProfit,
    profitMarginPercent: Number(margin), lowStockCount, totalItems, totalProducts: snap.size,
  };

  // Goods worth / profit figures are super_admin-only; everyone else still
  // gets stock counts (needed to know what's low/out) but not the money view.
  if (req.user.role !== ROLES.SUPER_ADMIN) {
    delete payload.stockValue;
    delete payload.expectedRevenue;
    delete payload.expectedProfit;
    delete payload.profitMarginPercent;
  }

  return success(res, payload);
});

module.exports = {
  createProduct, listProducts, getByBarcode, getProduct, updateProduct,
  deleteProduct, adjustStock, getProductHistory, getInventorySummary,
};
