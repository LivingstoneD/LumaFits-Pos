'use strict';
const { db } = require('../config/firebase');
const { success, failure } = require('../utils/response');
const { validDate } = require('../utils/ownerFinanceValidation');
const root = uid => db.collection('ownerPersonal').doc('v1').collection('users').doc(uid);
const rows = async (ref, field, limit=1000) => { const snap = await ref.orderBy(field, 'desc').limit(limit).get(); return snap.docs.map(d => ({id:d.id,...d.data()})); };
exports.getOverview = async (req,res) => {
  const from=req.query.from, to=req.query.to;
  if ((from && !validDate(from)) || (to && !validDate(to)) || (from && to && from>to)) return failure(res,'Choose a valid date range');
  const inRange = d => (!from || d>=from) && (!to || d<=to);
  try {
    const uid=req.user.uid, r=root(uid);
    const [tx, debts, trades, sessions, assignments, projects, habits, logs, settings] = await Promise.all([
      rows(r.collection('transactions'),'date',1500), r.collection('debts').limit(300).get(),
      rows(r.collection('tradingTrades'),'tradeDate',1000), rows(r.collection('learningSessions'),'date',1000),
      rows(r.collection('learningAssignments'),'dueDate',500), r.collection('learningProjects').limit(200).get(),
      r.collection('habits').where('active','==',true).limit(100).get(), r.collection('habitDailyLogs').limit(500).get(),
      r.collection('private').doc('financeSettings').get()
    ]);
    const ftx=tx.filter(x=>inRange(x.date||'')), ftrades=trades.filter(x=>inRange(x.tradeDate||'')), fsessions=sessions.filter(x=>inRange(x.date||''));
    const sum=(type)=>ftx.filter(x=>x.type===type).reduce((n,x)=>n+(Number(x.amountKobo)||0)/100,0);
    const debtList=debts.docs.map(d=>d.data()), outstanding=debtList.reduce((n,d)=>n+(Number(d.remainingAmountKobo)||0)/100,0);
    const grouped={}; ftrades.forEach(t=>{const c=t.currency||'USD';grouped[c] ||= {currency:c,trades:0,wins:0,losses:0,netPnl:0,rulesFollowed:0};const g=grouped[c];g.trades++;g.netPnl+=Number(t.pnl)||0;if(t.result==='win'||Number(t.pnl)>0)g.wins++;if(t.result==='loss'||Number(t.pnl)<0)g.losses++;if(t.rulesFollowed)g.rulesFollowed++;});
    Object.values(grouped).forEach(g=>{g.netPnl=Math.round(g.netPnl*100)/100;g.winRate=g.trades?Math.round(g.wins/g.trades*1000)/10:0;g.ruleAdherence=g.trades?Math.round(g.rulesFollowed/g.trades*100):0;});
    const minutes=fsessions.reduce((n,s)=>n+(Number(s.minutes)||0),0);
    const assignmentList=assignments.filter(a=>inRange(a.dueDate||''));
    const completed=assignmentList.filter(a=>a.status==='completed').length;
    const logList=logs.docs.map(d=>({date:d.id,...d.data()})).filter(x=>inRange(x.date));
    let possible=0,done=0; logList.forEach(l=>{const checks=l.checks||{};Object.values(checks).forEach(v=>{possible++;if(v===true)done++;});});
    const baseline=settings.exists?settings.data():{};
    const savings=(Number(baseline.initialSavingsKobo)||0)/100 + sum('savings_add')-sum('savings_withdrawal');
    const report={range:{from:from||null,to:to||null},finance:{income:sum('income'),expenses:sum('expense'),netCashFlow:sum('income')-sum('expense'),savingsBalance:savings,debtOutstanding:outstanding,debtPaid:sum('debt_payment'),transactionCount:ftx.length},trading:{accounts: Object.keys(grouped).length, trades:ftrades.length, byCurrency:Object.values(grouped)},learning:{studyMinutes:minutes,studyHours:Math.round(minutes/6)/10,sessions:fsessions.length,assignments:assignmentList.length,completedAssignments:completed,completionRate:assignmentList.length?Math.round(completed/assignmentList.length*100):0,activeProjects:projects.docs.filter(d=>d.data().active&&d.data().status!=='completed').length},habits:{activeHabits:habits.size,daysTracked:logList.length,completedChecks:done,totalChecks:possible,completionRate:possible?Math.round(done/possible*100):0},activity:{income:ftx.filter(x=>x.type==='income').length,expenses:ftx.filter(x=>x.type==='expense').length,tradeDays:new Set(ftrades.map(x=>x.tradeDate)).size}};
    return success(res,report,'Owner analytics loaded');
  } catch(e){console.error('[OWNER REPORTS]',e.message);return failure(res,'Unable to build your private analytics report',500);}
};
