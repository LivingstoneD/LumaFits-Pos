const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/constants');
const ctrl = require('../controllers/categoryController');

router.use(authenticate);

router.get('/', ctrl.listCategories);
router.post('/', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), ctrl.createCategory);
router.patch('/:id', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), ctrl.updateCategory);
router.delete('/:id', requireRole(ROLES.SUPER_ADMIN), ctrl.deleteCategory);

module.exports = router;
