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
    payments, deliveryStatus, branchId,
  } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return failure(res, 'Cart must contain at least one item', 400);
  }
  if (!Array.isArray(payments) || payments.length === 0) {
    return failure(res, 'At least one payment method is required', 400);
  }
  const validDeliveryStatuses = ['picked_up', 'pending_delivery'];
  if (!validDeliveryStatuses.includes(deliveryStatus)) {
    return failure(res, 'deliveryStatus must be "picked_up" or "pending_delivery"', 400);
  }

  const targetBranch = req.user.role === ROLES.SUPER_ADMIN ? (branchId || req.user.branchId) : req.user.branchId;

  // Load salesperson's commission profile
  const userDoc = await db.collection(COLLECTIONS.USERS).doc(req.user.uid).get();
  const commissionProfile = userDoc.data()?.commissionProfile || null;

  const sale = await db.runTransaction(async (tx) => {
    const productRefs = items.map((i) => db.collection(COLLECTIONS.PRODUCTS).doc(i.productId));
    const productDocs = await Promise.all(productRefs.map((r) => tx.get(r)));

    let subtotal = 0;
    let totalCost = 0;
    const lineItems = [];
    let anyBackordered = false;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const doc = productDocs[i];
      if (!doc.exists) throw Object.assign(new Error(`Product ${item.productId} not found`), { statusCode: 404 });
      const product = doc.data();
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

    const total = Math.max(0, subtotal - discount + tax);
    const grossProfit = subtotal - totalCost;
    const netProfit = grossProfit - discount;
    const totalCommission = lineItems.reduce((s, l) => s + l.commission, 0);

    const paidTotal = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
    if (Math.round(paidTotal) !== Math.round(total)) {
      throw Object.assign(new Error(`Payment total (${paidTotal}) does not match sale total (${total})`), { statusCode: 400 });
    }

    const saleRef = db.collection(COLLECTIONS.SALES).doc();
    const receiptNumber = await generateReceiptNumber(targetBranch);

    const effectiveDeliveryStatus = anyBackordered ? 'pending_delivery' : deliveryStatus;
    const commissionStatus = effectiveDeliveryStatus === 'picked_up' ? 'earned' : 'pending';

    const saleData = {
      receiptNumber,
      items: lineItems,
      subtotal, discount, tax, total,
      grossProfit, netProfit,
      payments,
      customerId: customerId || null,
      salespersonId: req.user.uid,
      salespersonName: req.user.fullName,
      branchId: targetBranch,
      deliveryStatus: effectiveDeliveryStatus,
      backordered: anyBackordered,
      commissionAmount: totalCommission,
      commissionStatus,
      createdAt: new Date().toISOString(),
    };

    tx.set(saleRef, saleData);

    for (const item of items) {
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

    return { id: saleRef.id, ...saleData };
  });

  // Loyalty points: 1 point per 100 currency units spent (simple default rule)
  if (customerId) {
    const points = Math.floor(sale.total / 100);
    if (points > 0) {
      const customerRef = db.collection(COLLECTIONS.CUSTOMERS).doc(customerId);
      await db.runTransaction(async (tx) => {
        const cDoc = await tx.get(customerRef);
        if (cDoc.exists) {
          const current = cDoc.data();
          tx.update(customerRef, {
            loyaltyPoints: (current.loyaltyPoints || 0) + points,
            totalSpent: (current.totalSpent || 0) + sale.total,
            lastPurchaseAt: new Date().toISOString(),
          });
        }
      });
      await db.collection(COLLECTIONS.LOYALTY_TRANSACTIONS).add({
        customerId, saleId: sale.id, points, type: 'earned', createdAt: new Date().toISOString(),
      });
    }
  }

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'CREATE_SALE',
    entity: 'sale', entityId: sale.id, branchId: targetBranch, details: { total: sale.total },
  });

  await notifyRoles([ROLES.SUPER_ADMIN, ROLES.MANAGER], 'new_sale', `${req.user.fullName} made a sale of ${sale.total} (${sale.receiptNumber})`);

  for (const item of items) {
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

    if (status === 'cancelled' || status === 'returned') {
      // Reverse stock for every line
      for (const item of sale.items) {
        const pRef = db.collection(COLLECTIONS.PRODUCTS).doc(item.productId);
        const pDoc = await tx.get(pRef);
        if (pDoc.exists) {
          tx.update(pRef, { quantity: pDoc.data().quantity + item.quantity, updatedAt: now });
        }
      }
      tx.update(saleRef, {
        deliveryStatus: status, commissionStatus: 'cancelled',
        statusReason: status, statusNote: note || null, statusChangedAt: now, statusChangedBy: req.user.uid,
      });

      const commSnap = await db.collection(COLLECTIONS.COMMISSIONS).where('saleId', '==', req.params.id).get();
      commSnap.forEach((doc) => tx.update(doc.ref, { status: 'cancelled' }));
    } else {
      // Delivered → commission becomes earned
      tx.update(saleRef, { deliveryStatus: 'delivered', commissionStatus: 'earned', statusChangedAt: now, statusChangedBy: req.user.uid });
      const commSnap = await db.collection(COLLECTIONS.COMMISSIONS).where('saleId', '==', req.params.id).get();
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
  return success(res, { id: doc.id, ...doc.data() });
});

module.exports = { createSale, updateDeliveryStatus, listSales, getSale };
