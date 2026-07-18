const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const ctrl = require('../controllers/dashboardController');

router.use(authenticate);

router.get('/overview', ctrl.getOverview);
router.get('/trend', ctrl.getTrend);

module.exports = router;
