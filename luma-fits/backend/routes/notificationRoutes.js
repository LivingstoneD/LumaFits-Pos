const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const ctrl = require('../controllers/notificationController');

router.use(authenticate);

router.get('/', ctrl.listNotifications);
router.patch('/:id/read', ctrl.markRead);

module.exports = router;
