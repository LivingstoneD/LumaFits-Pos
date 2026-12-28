const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/constants');
const ctrl = require('../controllers/salesController');

router.use(authenticate);

router.get('/', ctrl.listSales);
router.get('/:id', ctrl.getSale);
router.post('/', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.SALESPERSON), ctrl.createSale);
router.patch('/:id/delivery-status', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), ctrl.updateDeliveryStatus);

module.exports = router;
