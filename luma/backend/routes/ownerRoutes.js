const router = require('express').Router();
const { authenticate, requireOwner } = require('../middleware/auth');
const { success } = require('../utils/response');
const finance = require('../controllers/ownerFinanceController');
const habits = require('../controllers/ownerHabitsController');
const learning = require('../controllers/ownerLearningController');
const trading = require('../controllers/ownerTradingController');
const reports = require('../controllers/ownerReportsController');
const goals = require('../controllers/ownerGoalsController');

// Every private owner endpoint is protected by verified Firebase identity and OWNER_UID.
router.use(authenticate, requireOwner);
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');
  next();
});
router.get('/access', (req, res) => success(res, { allowed: true, area: 'owner-control-centre' }, 'Owner access verified'));
router.get('/finance/overview', finance.getOverview);
router.put('/finance/baseline', finance.saveBaseline);
router.get('/finance/transactions', finance.listTransactions);
router.post('/finance/transactions', finance.createTransaction);
router.post('/finance/debts', finance.createDebt);
router.post('/finance/debts/:debtId/payments', finance.payDebt);
router.get('/habits/day', habits.getDay);
router.post('/habits', habits.createHabit);
router.put('/habits/daily-review', habits.saveReview);
router.put('/habits/:habitId', habits.updateHabit);
router.delete('/habits/:habitId', habits.archiveHabit);
router.post('/habits/:habitId/check-in', habits.checkIn);
router.get('/learning/overview', learning.getOverview);
router.post('/learning/courses', learning.createCourse);
router.post('/learning/assignments', learning.createAssignment);
router.put('/learning/assignments/:assignmentId', learning.updateAssignment);
router.post('/learning/sessions', learning.createSession);
router.post('/learning/projects', learning.createProject);
router.put('/learning/projects/:projectId', learning.updateProject);
router.get('/trading/overview', trading.getOverview);
router.get('/reports/overview', reports.getOverview);
router.get('/goals/overview', goals.getOverview);
router.post('/goals', goals.create);
router.put('/goals/:goalId', goals.update);
router.post('/goals/:goalId/milestones', goals.addMilestone);
router.put('/goals/:goalId/milestones/:milestoneId', goals.toggleMilestone);
router.delete('/goals/:goalId', goals.archive);
router.post('/trading/accounts', trading.createAccount);
router.post('/trading/trades', trading.createTrade);

module.exports = router;
