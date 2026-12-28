const crypto = require('crypto');
const { db } = require('../config/firebase');
const { COLLECTIONS, ROLES } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');
const { generateReceiptNumber } = require('../utils/idGenerator');
const { notifyRoles, notifyUser } = require('../utils/notify');

/**
 * Computes commission for a single sale line based on the salesperson's
 * commission profile, which can be: percentage | fixed | product-specific.
 * profile shape (stored on the user doc, field "commissionProfile"):
 *  { type: 'percentage', value: 5 }
 *  { type: 'fixed', value: 500 }
 *  { type: 'product', rules: { [productId]: amount } }
 */
function computeLineCommission(profile, item, lineProfit) {
  if (!profile) return 0;
  if (profile.type === 'percentage') return (lineProfit * profile.value) / 100;
  if (profile.type === 'fixed') return profile.value * item.quantity;
  if (profile.type === 'product') return (profile.rules?.[item.productId] || 0) * item.quantity;
  return 0;
}

// POST /api/sales  — full checkout: cart items, discount, tax, payment(s), delivery status
const createSale = asyncHandler(async (req, res) => {
  const {
    items, customerId, discount = 0, tax = 0,
    payments, deliveryStatus, branchId, priceSnapshot = [], clientCreatedAt,
  } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return failure(res, 'Cart must contain at least one item', 400);
  }
  if (customerId !== undefined && customerId !== null &&
      (typeof customerId !== 'string' || !customerId.trim())) {
    return failure(res, 'customerId must be a valid customer ID', 400);
  }
  if (!Array.isArray(payments) || payments.length === 0) {
    return failure(res, 'At least one payment method is required', 400);
  }

  // Never trust monetary values or cart quantities supplied by the browser.
  const numericDiscount = Number(discount);
  const numericTax = Number(tax);
  if (!Number.isFinite(numericDiscount) || numericDiscount < 0 ||
      !Number.isFinite(numericTax) || numericTax < 0) {
    return failure(res, 'Discount and tax must be valid non-negative numbers', 400);
  }

  const allowedPaymentMethods = new Set(['cash', 'pos', 'transfer', 'qr']);
  const normalizedPayments = payments.map((payment) => ({
    method: String(payment?.method || '').toLowerCase(),
    amount: Number(payment?.amount),
  }));
  if (normalizedPayments.some((payment) => !allowedPaymentMethods.has(payment.method) ||
      !Number.isFinite(payment.amount) || payment.amount <= 0)) {
    return failure(res, 'Each payment must have a supported method and a positive valid amount', 400);
  }

  // Aggregate repeated product lines so stock is checked and deducted once per product.
  const quantitiesByProduct = new Map();
  for (const item of items) {
    if (!item || typeof item.productId !== 'string' || !item.productId.trim() ||
        !Number.isSafeInteger(Number(item.quantity)) || Number(item.quantity) <= 0) {
      return failure(res, 'Each cart item must have a productId and a positive whole-number quantity', 400);
    }
    quantitiesByProduct.set(item.productId, (quantitiesByProduct.get(item.productId) || 0) + Number(item.quantity));
  }
  const normalizedItems = [...quantitiesByProduct.entries()].map(([productId, quantity]) => ({ productId, quantity }));
  if (normalizedItems.some((item) => !Number.isSafeInteger(item.quantity))) {
    return failure(res, 'Combined product quantity is too large', 400);
  }

  // Offline sales carry the price the cashier saw when the sale was made.
  // The client price is never used to calculate the sale; it is only compared
  // against the authoritative Firestore price so an offline receipt cannot be
  // silently synchronized at a different price.
  if (!Array.isArray(priceSnapshot)) {
    return failure(res, 'priceSnapshot must be an array when supplied', 400);
  }
  const expectedPrices = new Map();
  for (const entry of priceSnapshot) {
    if (!entry || typeof entry.productId !== 'string' || !entry.productId.trim() ||
        !Number.isFinite(Number(entry.sellingPrice)) || Number(entry.sellingPrice) < 0 ||
        expectedPrices.has(entry.productId)) {
      return failure(res, 'Each price snapshot entry must contain a unique productId and valid sellingPrice', 400);
    }
    expectedPrices.set(entry.productId, Number(entry.sellingPrice));
  }
  if (expectedPrices.size && normalizedItems.some((item) => !expectedPrices.has(item.productId))) {
    return failure(res, 'A price snapshot is missing for one or more cart items', 400);
  }
  let saleCreatedAt = new Date().toISOString();
  if (clientCreatedAt !== undefined) {
    const parsedClientTime = Date.parse(clientCreatedAt);
    const nowMs = Date.now();
    const maxAgeMs = 30 * 24 * 60 * 60 * 1000;
    if (typeof clientCreatedAt !== 'string' || !Number.isFinite(parsedClientTime) ||
        parsedClientTime > nowMs + 5 * 60 * 1000 || parsedClientTime < nowMs - maxAgeMs) {
      return failure(res, 'clientCreatedAt must be a valid timestamp no more than 5 minutes in the future or 30 days old', 400);
    }
    saleCreatedAt = new Date(parsedClientTime).toISOString();
  }

  const validDeliveryStatuses = ['picked_up', 'pending_delivery'];
  if (!validDeliveryStatuses.includes(deliveryStatus)) {
    return failure(res, 'deliveryStatus must be "picked_up" or "pending_delivery"', 400);
  }

  const targetBranch = req.user.role === ROLES.SUPER_ADMIN ? (branchId || req.user.branchId) : req.user.branchId;
  if (!targetBranch) {
    return failure(res, 'A branch must be assigned before processing sales', 400);
  }

  // Every checkout must carry a stable idempotency key. The frontend keeps
  // the same key when retrying the same payload after a timeout/network error.
  const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
  if (idempotencyKey.length < 16 || idempotencyKey.length > 200) {
    return failure(res, 'A valid Idempotency-Key header (16–200 characters) is required', 400);
  }
  const requestPayload = {
    items: normalizedItems,
    customerId: customerId || null,
    discount: numericDiscount,
    tax: numericTax,
    payments: normalizedPayments,
    deliveryStatus,
    branchId: targetBranch,
  };
  // Preserve compatibility with requests created before price snapshots were introduced.
  if (Object.prototype.hasOwnProperty.call(req.body, 'priceSnapshot')) {
    requestPayload.priceSnapshot = [...expectedPrices.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([productId, sellingPrice]) => ({ productId, sellingPrice }));
  }
  const requestHash = crypto.createHash('sha256').update(JSON.stringify(requestPayload)).digest('hex');
  // Hash the key so arbitrary client input never becomes a Firestore document ID.
  const idempotencyDocId = crypto.createHash('sha256').update(`${req.user.uid}:${idempotencyKey}`).digest('hex');
  const idempotencyRef = db.collection(COLLECTIONS.SALE_IDEMPOTENCY).doc(idempotencyDocId);
  const newSaleRef = db.collection(COLLECTIONS.SALES).doc();

  // Load salesperson's commission profile
  const userDoc = await db.collection(COLLECTIONS.USERS).doc(req.user.uid).get();
  const commissionProfile = userDoc.data()?.commissionProfile || null;

  const transactionResult = await db.runTransaction(async (tx) => {
    // Read the idempotency record first. Concurrent retries will conflict and
    // retry this transaction, then return the already-committed sale.
    const existingKeyDoc = await tx.get(idempotencyRef);
    if (existingKeyDoc.exists) {
      const existingKey = existingKeyDoc.data();
      if (existingKey.requestHash !== requestHash) {
        throw Object.assign(new Error('This Idempotency-Key was already used for a different checkout'), { statusCode: 409 });
      }
      const existingSaleDoc = await tx.get(db.collection(COLLECTIONS.SALES).doc(existingKey.saleId));
      if (!existingSaleDoc.exists) {
        throw Object.assign(new Error('The prior checkout record could not be found; contact an administrator before retrying'), { statusCode: 409 });
      }
      return { sale: { id: existingSaleDoc.id, ...existingSaleDoc.data() }, replayed: true };
    }

    const productRefs = normalizedItems.map((i) => db.collection(COLLECTIONS.PRODUCTS).doc(i.productId));
    const productDocs = await Promise.all(productRefs.map((r) => tx.get(r)));
    const customerRef = customerId ? db.collection(COLLECTIONS.CUSTOMERS).doc(customerId) : null;
    const customerDoc = customerRef ? await tx.get(customerRef) : null;
    if (customerRef && !customerDoc.exists) {
      throw Object.assign(new Error('Selected customer was not found'), { statusCode: 404 });
    }
    if (customerDoc && req.user.role !== ROLES.SUPER_ADMIN && customerDoc.data().branchId && customerDoc.data().branchId !== targetBranch) {
      throw Object.assign(new Error('Selected customer does not belong to this branch'), { statusCode: 403 });
    }

    let subtotal = 0;
    let totalCost = 0;
    const lineItems = [];
    let anyBackordered = false;

    for (let i = 0; i < normalizedItems.length; i++) {
      const item = normalizedItems[i];
      const doc = productDocs[i];
      if (!doc.exists) throw Object.assign(new Error(`Product ${item.productId} not found`), { statusCode: 404 });
      const product = doc.data();
      if (product.branchId !== targetBranch) {
        throw Object.assign(new Error(`Product ${item.productId} does not belong to the selected branch`), { statusCode: 403 });
      }
      if (product.active === false) {
        throw Object.assign(new Error(`Product ${product.name} is inactive`), { statusCode: 400 });
      }
      if (!Number.isFinite(Number(product.sellingPrice)) || Number(product.sellingPrice) < 0 ||
          !Number.isFinite(Number(product.costPrice)) || Number(product.costPrice) < 0 ||
          !Number.isFinite(Number(product.quantity)) || Number(product.quantity) < 0) {
        throw Object.assign(new Error(`Product ${product.name} has invalid price or stock data`), { statusCode: 400 });
      }
      if (expectedPrices.has(item.productId) && Number(product.sellingPrice) !== expectedPrices.get(item.productId)) {
        throw Object.assign(new Error(`The price for ${product.name} changed after this cart was loaded. Refresh products and review the sale before retrying.`), { statusCode: 409 });
      }
      const isPreOrder = product.availability === 'pre_order';

      if (!isPreOrder && product.quantity < item.quantity) {
        throw Object.assign(new Error(`Insufficient stock for ${product.name}`), { statusCode: 400 });
      }
      if (isPreOrder && product.quantity < item.quantity) {
        anyBackordered = true;
      }

      const lineTotal = product.sellingPrice * item.quantity;
      const lineCost = product.costPrice * item.quantity;
      const lineProfit = lineTotal - lineCost;
      const commission = computeLineCommission(commissionProfile, item, lineProfit);

      subtotal += lineTotal;
      totalCost += lineCost;

      lineItems.push({
        productId: item.productId,
        name: product.name,
        sku: product.sku,
        quantity: item.quantity,
        unitPrice: product.sellingPrice,
        lineTotal,
        lineCost,
        commission,
      });

      tx.update(productRefs[i], {
        quantity: Math.max(0, product.quantity - item.quantity),
        updatedAt: new Date().toISOString(),
      });
    }

    if (numericDiscount > subtotal) {
      throw Object.assign(new Error('Discount cannot exceed the subtotal'), { statusCode: 400 });
    }
    const total = Math.max(0, subtotal - numericDiscount + numericTax);
    const grossProfit = subtotal - totalCost;
    const netProfit = grossProfit - numericDiscount;
    const totalCommission = lineItems.reduce((s, l) => s + l.commission, 0);

    const paidTotal = normalizedPayments.reduce((s, p) => s + p.amount, 0);
    if (Math.round(paidTotal * 100) !== Math.round(total * 100)) {
      throw Object.assign(new Error(`Payment total (${paidTotal}) does not match sale total (${total})`), { statusCode: 400 });
    }

    const saleRef = newSaleRef;
    const receiptNumber = await generateReceiptNumber(targetBranch);

    const effectiveDeliveryStatus = anyBackordered ? 'pending_delivery' : deliveryStatus;
    const commissionStatus = effectiveDeliveryStatus === 'picked_up' ? 'earned' : 'pending';

    const saleData = {
      receiptNumber,
      items: lineItems,
      subtotal, discount: numericDiscount, tax: numericTax, total,
      grossProfit, netProfit,
      payments: normalizedPayments,
      customerId: customerId || null,
      salespersonId: req.user.uid,
      salespersonName: req.user.fullName,
      branchId: targetBranch,
      deliveryStatus: effectiveDeliveryStatus,
      backordered: anyBackordered,
      commissionAmount: totalCommission,
      commissionStatus,
      createdAt: saleCreatedAt,
      recordedAt: new Date().toISOString(),
      ...(clientCreatedAt !== undefined ? { clientCreatedAt: saleCreatedAt } : {}),
    };

    tx.set(saleRef, saleData);
    tx.create(idempotencyRef, {
      userId: req.user.uid,
      requestHash,
      saleId: saleRef.id,
      branchId: targetBranch,
      createdAt: new Date().toISOString(),
    });

    // Keep loyalty totals in the same transaction as the sale so a timeout/retry
    // cannot create a sale without its corresponding customer total/points update.
    if (customerDoc && customerRef) {
      const currentCustomer = customerDoc.data();
      const points = Math.floor(total / 100);
      tx.update(customerRef, {
        loyaltyPoints: (Number(currentCustomer.loyaltyPoints) || 0) + points,
        totalSpent: (Number(currentCustomer.totalSpent) || 0) + total,
        lastPurchaseAt: saleData.createdAt,
      });
      if (points > 0) {
        tx.set(db.collection(COLLECTIONS.LOYALTY_TRANSACTIONS).doc(saleRef.id), {
          customerId, saleId: saleRef.id, points, type: 'earned', createdAt: saleData.createdAt,
        });
      }
    }

    for (const item of normalizedItems) {
      tx.set(db.collection(COLLECTIONS.INVENTORY_LOGS).doc(), {
        productId: item.productId,
        type: 'stock_out',
        quantity: item.quantity,
        reason: `Sale ${receiptNumber}`,
        userId: req.user.uid,
        branchId: targetBranch,
        createdAt: new Date().toISOString(),
      });
    }

    if (totalCommission > 0) {
      tx.set(db.collection(COLLECTIONS.COMMISSIONS).doc(), {
        saleId: saleRef.id,
        receiptNumber,
        salespersonId: req.user.uid,
        amount: totalCommission,
        status: commissionStatus, // earned | pending | cancelled
        branchId: targetBranch,
        createdAt: new Date().toISOString(),
      });
    }

    return { sale: { id: saleRef.id, ...saleData }, replayed: false };
  });

  const sale = transactionResult.sale;
  // A retried request returns the original sale and must not repeat non-transactional
  // loyalty, audit, or notification side effects.
  if (transactionResult.replayed) {
    return success(res, sale, 'Sale already completed for this checkout request', 200);
  }

  // Customer loyalty totals are committed atomically with the sale above.

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'CREATE_SALE',
    entity: 'sale', entityId: sale.id, branchId: targetBranch, details: { total: sale.total },
  });

  await notifyRoles([ROLES.SUPER_ADMIN, ROLES.MANAGER], 'new_sale', `${req.user.fullName} made a sale of ${sale.total} (${sale.receiptNumber})`);

  for (const item of normalizedItems) {
    const productDoc = await db.collection(COLLECTIONS.PRODUCTS).doc(item.productId).get();
    if (productDoc.exists) {
      const p = productDoc.data();
      if (p.quantity <= p.minStockLevel) {
        await notifyRoles([ROLES.SUPER_ADMIN, ROLES.MANAGER], 'low_stock',
          p.quantity === 0 ? `${p.name} is now out of stock` : `${p.name} is low on stock (${p.quantity} left)`);
      }
    }
  }

  return success(res, sale, 'Sale completed', 201);
});

// PATCH /api/sales/:id/delivery-status  { status: 'delivered'|'cancelled' }
const updateDeliveryStatus = asyncHandler(async (req, res) => {
  const { status, note } = req.body;
  if (!['delivered', 'cancelled', 'returned'].includes(status)) {
    return failure(res, 'status must be "delivered", "cancelled" or "returned"', 400);
  }

  const saleRef = db.collection(COLLECTIONS.SALES).doc(req.params.id);
  let saleForNotify = null;

  await db.runTransaction(async (tx) => {
    const saleDoc = await tx.get(saleRef);
    if (!saleDoc.exists) throw Object.assign(new Error('Sale not found'), { statusCode: 404 });
    const sale = saleDoc.data();
    saleForNotify = sale;
    if (req.user.role !== ROLES.SUPER_ADMIN && sale.branchId !== req.user.branchId) {
      throw Object.assign(new Error('You cannot modify sales outside your branch'), { statusCode: 403 });
    }

    if (['cancelled', 'returned'].includes(sale.deliveryStatus)) {
      throw Object.assign(new Error('This sale has already been cancelled or returned'), { statusCode: 400 });
    }

    if (status === 'cancelled' && sale.deliveryStatus !== 'pending_delivery') {
      throw Object.assign(new Error('Only a sale still pending delivery can be cancelled. Use "Returned" if the item already left the store.'), { statusCode: 400 });
    }
    if (status === 'returned' && !['picked_up', 'delivered'].includes(sale.deliveryStatus)) {
      throw Object.assign(new Error('Only a picked-up or delivered sale can be marked as returned.'), { statusCode: 400 });
    }

    const now = new Date().toISOString();
    const shouldReverseStock = status === 'cancelled' || status === 'returned';
    const productEntries = [];
    if (shouldReverseStock) {
      // Complete every transaction read before any write, as required by Firestore.
      const refsById = new Map();
      for (const item of (sale.items || [])) {
        if (!refsById.has(item.productId)) refsById.set(item.productId, { ref: db.collection(COLLECTIONS.PRODUCTS).doc(item.productId), quantity: 0 });
        refsById.get(item.productId).quantity += Number(item.quantity) || 0;
      }
      for (const entry of refsById.values()) {
        const productDoc = await tx.get(entry.ref);
        productEntries.push({ ...entry, doc: productDoc });
      }
    }
    const commissionQuery = db.collection(COLLECTIONS.COMMISSIONS).where('saleId', '==', req.params.id);
    const commSnap = await tx.get(commissionQuery);

    if (shouldReverseStock) {
      for (const entry of productEntries) {
        if (entry.doc.exists) {
          const currentQuantity = Number(entry.doc.data().quantity) || 0;
          tx.update(entry.ref, { quantity: currentQuantity + entry.quantity, updatedAt: now });
        }
      }
      tx.update(saleRef, {
        deliveryStatus: status, commissionStatus: 'cancelled',
        statusReason: status, statusNote: note || null, statusChangedAt: now, statusChangedBy: req.user.uid,
      });
      commSnap.forEach((doc) => tx.update(doc.ref, { status: 'cancelled' }));
    } else {
      // Delivered → commission becomes earned
      tx.update(saleRef, { deliveryStatus: 'delivered', commissionStatus: 'earned', statusChangedAt: now, statusChangedBy: req.user.uid });
      commSnap.forEach((doc) => tx.update(doc.ref, { status: 'earned' }));
    }
  });

  if (saleForNotify && (status === 'cancelled' || status === 'returned')) {
    await notifyUser(
      saleForNotify.salespersonId, 'sale_status_changed',
      `Your sale ${saleForNotify.receiptNumber} was marked as ${status}${note ? ` — ${note}` : ''}. The commission on it has been removed.`,
    );
  }

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: `SALE_${status.toUpperCase()}`,
    entity: 'sale', entityId: req.params.id, details: { note },
  });

  return success(res, null, `Sale marked as ${status}`);
});

// GET /api/sales?branchId=&salespersonId=&from=&to=
// Salespeople always get the last 30 days (enough to reprint a recent receipt).
// Super_admin/manager/accountant get full history unless they pass from/to.
const listSales = asyncHandler(async (req, res) => {
  // Equality filters only here (no orderBy/range in the same Firestore query) —
  // combining those on different fields needs a composite index that doesn't
  // exist, which is what was causing 500s. Sort and date-filter in JS instead.
  let query = db.collection(COLLECTIONS.SALES);

  const branchId = req.user.role === ROLES.SUPER_ADMIN ? req.query.branchId : req.user.branchId;
  if (req.user.role !== ROLES.SUPER_ADMIN && !branchId) {
    return failure(res, 'Your account must be assigned to a branch', 403);
  }
  if (branchId) query = query.where('branchId', '==', branchId);

  if (req.user.role === ROLES.SALESPERSON) {
    query = query.where('salespersonId', '==', req.user.uid);
  } else if (req.query.salespersonId) {
    query = query.where('salespersonId', '==', req.query.salespersonId);
  }

  const snap = await query.get();
  let sales = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  if (req.query.from || req.query.to) {
    const from = req.query.from ? new Date(req.query.from) : new Date(0);
    const to = req.query.to ? new Date(req.query.to) : new Date();
    sales = sales.filter((s) => { const d = new Date(s.createdAt); return d >= from && d <= to; });
  } else if (req.user.role === ROLES.SALESPERSON) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);
    sales = sales.filter((s) => new Date(s.createdAt) >= cutoff);
  }

  sales.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  // Everyone else (admin/manager/accountant) gets effectively unlimited history;
  // still cap at a generous number so a single response can't balloon forever.
  const cap = req.user.role === ROLES.SALESPERSON ? 500 : 5000;
  return success(res, sales.slice(0, cap));
});

const getSale = asyncHandler(async (req, res) => {
  const doc = await db.collection(COLLECTIONS.SALES).doc(req.params.id).get();
  if (!doc.exists) return failure(res, 'Sale not found', 404);
  const sale = doc.data();
  if (req.user.role !== ROLES.SUPER_ADMIN && sale.branchId !== req.user.branchId) {
    return failure(res, 'You cannot access sales outside your branch', 403);
  }
  if (req.user.role === ROLES.SALESPERSON && sale.salespersonId !== req.user.uid) {
    return failure(res, 'You can only access your own sales', 403);
  }
  return success(res, { id: doc.id, ...sale });
});

module.exports = { createSale, updateDeliveryStatus, listSales, getSale };
