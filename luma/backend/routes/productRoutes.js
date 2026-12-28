const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/constants');
const ctrl = require('../controllers/productController');

router.use(authenticate);

router.get('/summary', ctrl.getInventorySummary);
router.get('/barcode/:barcode', ctrl.getByBarcode);
router.get('/', ctrl.listProducts);
router.get('/:id', ctrl.getProduct);
router.get('/:id/history', ctrl.getProductHistory);

router.post('/', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), ctrl.createProduct);
router.patch('/:id', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), ctrl.updateProduct);
router.delete('/:id', requireRole(ROLES.SUPER_ADMIN), ctrl.deleteProduct);
router.post('/:id/stock', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), ctrl.adjustStock);

module.exports = router;
