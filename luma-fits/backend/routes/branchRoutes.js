const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/constants');
const ctrl = require('../controllers/branchController');

router.use(authenticate);

router.get('/', ctrl.listBranches);
router.post('/', requireRole(ROLES.SUPER_ADMIN), ctrl.createBranch);
router.post('/transfer-stock', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), ctrl.transferStock);

module.exports = router;
