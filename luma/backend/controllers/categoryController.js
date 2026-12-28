const { db } = require('../config/firebase');
const { COLLECTIONS } = require('../config/constants');
const { success, failure } = require('../utils/response');
const { asyncHandler, logActivity } = require('../middleware/errorHandler');

// GET /api/categories — any authenticated user (needed for POS browsing + product forms)
const listCategories = asyncHandler(async (req, res) => {
  const snap = await db.collection(COLLECTIONS.CATEGORIES).get();
  const categories = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  categories.sort((a, b) => a.name.localeCompare(b.name));
  return success(res, categories);
});

// POST /api/categories  (super_admin, manager)
const createCategory = asyncHandler(async (req, res) => {
  const { name, imageUrl } = req.body;
  if (!name || !name.trim()) return failure(res, 'A category name is required', 400);

  const existing = await db.collection(COLLECTIONS.CATEGORIES)
    .where('name', '==', name.trim()).limit(1).get();
  if (!existing.empty) return failure(res, 'A category with this name already exists', 400);

  const category = {
    name: name.trim(),
    imageUrl: imageUrl || null,
    createdBy: req.user.uid,
    createdAt: new Date().toISOString(),
  };
  const ref = await db.collection(COLLECTIONS.CATEGORIES).add(category);

  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'CREATE_CATEGORY', entity: 'category', entityId: ref.id,
  });

  return success(res, { id: ref.id, ...category }, 'Category created', 201);
});

// PATCH /api/categories/:id  (super_admin, manager)
const updateCategory = asyncHandler(async (req, res) => {
  const ref = db.collection(COLLECTIONS.CATEGORIES).doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return failure(res, 'Category not found', 404);

  const updates = {};
  if (req.body.name !== undefined) updates.name = req.body.name.trim();
  if (req.body.imageUrl !== undefined) updates.imageUrl = req.body.imageUrl;
  if (Object.keys(updates).length === 0) return failure(res, 'No valid fields to update', 400);

  await ref.update(updates);
  return success(res, updates, 'Category updated');
});

// DELETE /api/categories/:id  (super_admin only)
// Products keep their category name as free text either way (not a hard
// reference), so deleting a category never breaks existing products —
// it just stops appearing as a choice for new ones.
const deleteCategory = asyncHandler(async (req, res) => {
  const ref = db.collection(COLLECTIONS.CATEGORIES).doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return failure(res, 'Category not found', 404);
  await ref.delete();
  await logActivity({
    userId: req.user.uid, userName: req.user.fullName, action: 'DELETE_CATEGORY', entity: 'category', entityId: req.params.id,
  });
  return success(res, null, 'Category deleted');
});

module.exports = { listCategories, createCategory, updateCategory, deleteCategory };
