const { db } = require('../config/firebase');
const { COLLECTIONS } = require('../config/constants');

/**
 * Atomically increments a named counter in Firestore and returns the new value.
 * Used so SKUs / receipt numbers never collide, even with concurrent requests.
 */
async function nextSequence(counterName) {
  const ref = db.collection(COLLECTIONS.COUNTERS).doc(counterName);
  const result = await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    const current = doc.exists ? doc.data().value : 0;
    const next = current + 1;
    tx.set(ref, { value: next }, { merge: true });
    return next;
  });
  return result;
}

async function generateSKU(category = 'GEN') {
  const seq = await nextSequence('sku');
  const prefix = category.substring(0, 3).toUpperCase();
  return `LF-${prefix}-${String(seq).padStart(5, '0')}`;
}

async function generateReceiptNumber(branchCode = 'MAIN') {
  const seq = await nextSequence('receipt');
  const date = new Date();
  const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  return `RCPT-${branchCode}-${ymd}-${String(seq).padStart(6, '0')}`;
}

async function generateBarcode() {
  // EAN-13-style numeric barcode derived from the sequence counter.
  const seq = await nextSequence('barcode');
  const base = `200${String(seq).padStart(9, '0')}`; // 12 digits, "20" prefix = internal use range
  const checkDigit = calculateEAN13CheckDigit(base);
  return base + checkDigit;
}

function calculateEAN13CheckDigit(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const n = parseInt(digits[i], 10);
    sum += i % 2 === 0 ? n : n * 3;
  }
  const mod = sum % 10;
  return mod === 0 ? 0 : 10 - mod;
}

module.exports = { nextSequence, generateSKU, generateReceiptNumber, generateBarcode };
