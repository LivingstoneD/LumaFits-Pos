const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/constants');
const ctrl = require('../controllers/commissionController');

router.use(authenticate);

router.get('/my-summary', requireRole(ROLES.SALESPERSON), ctrl.getMyCommissionSummary);
router.get('/overview', requireRole(ROLES.SUPER_ADMIN), ctrl.getCommissionsOverview);
router.post('/backfill', requireRole(ROLES.SUPER_ADMIN), ctrl.backfillCommissions);

router.get('/withdrawals', ctrl.listWithdrawals);
router.post('/withdrawals', requireRole(ROLES.SALESPERSON), ctrl.requestWithdrawal);
router.patch('/withdrawals/:id', requireRole(ROLES.SUPER_ADMIN, ROLES.ACCOUNTANT), ctrl.reviewWithdrawal);

module.exports = router;
