const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/constants');
const ctrl = require('../controllers/customerController');

router.use(authenticate);

router.get('/', ctrl.listCustomers);
router.get('/:id', ctrl.getCustomer);
router.post('/', ctrl.createCustomer);
router.patch('/:id', ctrl.updateCustomer);
router.post('/:id/redeem', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.SALESPERSON), ctrl.redeemPoints);

module.exports = router;
