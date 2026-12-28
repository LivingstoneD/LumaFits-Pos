const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const { ROLES } = require('../config/constants');
const ctrl = require('../controllers/authController');

router.use(authenticate);

router.get('/me', ctrl.getProfile);
router.patch('/me', ctrl.updateOwnProfile);
router.post('/request-otp', ctrl.requestOtp);
router.patch('/complete-password-change', ctrl.completePasswordChange);

router.get('/users', requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), ctrl.listUsers);
router.post('/create-user', requireRole(ROLES.SUPER_ADMIN), ctrl.createUser);
router.patch('/users/:uid/disable', requireRole(ROLES.SUPER_ADMIN), ctrl.toggleUserDisabled);
router.patch('/users/:uid/commission-profile', requireRole(ROLES.SUPER_ADMIN), ctrl.setCommissionProfile);

module.exports = router;
