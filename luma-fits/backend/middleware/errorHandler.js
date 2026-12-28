const { failure } = require('../utils/response');
const { db } = require('../config/firebase');
const { COLLECTIONS } = require('../config/constants');

// Catches anything thrown/rejected inside async route handlers (used via asyncHandler wrapper)
function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

// Express error-handling middleware (must have 4 args)
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  console.error('[ERROR]', err);

  if (err.code === 'permission-denied') {
    return failure(res, 'Permission denied', 403);
  }
  if (err.type === 'entity.parse.failed') {
    return failure(res, 'Malformed request body', 400);
  }

  const status = err.statusCode || 500;
  const message = process.env.NODE_ENV === 'production' && status === 500
    ? 'Internal server error'
    : err.message || 'Internal server error';

  return failure(res, message, status);
}

function notFound(req, res) {
  return failure(res, `Route ${req.originalUrl} not found`, 404);
}

/**
 * Writes an audit log entry. Never throws (best-effort) so a logging failure
 * can't break the actual business operation.
 */
async function logActivity({ userId, userName, action, entity, entityId, branchId, details }) {
  try {
    await db.collection(COLLECTIONS.AUDIT_LOGS).add({
      userId,
      userName,
      action,
      entity,
      entityId: entityId || null,
      branchId: branchId || null,
      details: details || null,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[AUDIT LOG FAILED]', err);
  }
}

module.exports = { asyncHandler, errorHandler, notFound, logActivity };
