const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/constants');
const ctrl = require('../controllers/settingsController');

router.use(authenticate);

router.get('/store', ctrl.getStoreSettings);
router.patch('/store', requireRole(ROLES.SUPER_ADMIN, ROLES.ACCOUNTANT), ctrl.updateStoreSettings);

module.exports = router;
