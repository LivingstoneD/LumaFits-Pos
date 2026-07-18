const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/constants');
const ctrl = require('../controllers/expenseController');

router.use(authenticate);

router.get('/', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.ACCOUNTANT), ctrl.listExpenses);
router.post('/', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER, ROLES.ACCOUNTANT), ctrl.createExpense);
router.delete('/:id', requireRole(ROLES.SUPER_ADMIN, ROLES.ACCOUNTANT), ctrl.deleteExpense);

module.exports = router;
