'use strict';
const { db, admin } = require('../config/firebase');
const { success, failure } = require('../utils/response');
const { validDate, cleanText } = require('../utils/ownerFinanceValidation');
const root = uid => db.collection('ownerPersonal').doc('v1').collection('users').doc(uid).collection('goals');
const stamp = () => admin.firestore.FieldValue.serverTimestamp();
const serialize = d => ({ id: d.id, ...d.data() });
const categories = ['finance','business','school','programming','health','spirituality','personal','debt','other'];
const statuses = ['not_started','in_progress','completed','paused'];
exports.getOverview = async (req,res) => {
  try {
    const snap = await root(req.user.uid).where('archived','==',false).limit(200).get();
    const goals = snap.docs.map(serialize).sort((a,b) => (a.targetDate||'9999').localeCompare(b.targetDate||'9999'));
    const active = goals.filter(g=>g.status!=='completed' && g.status!=='paused');
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos'}).format(new Date());
    return success(res,{goals,summary:{total:goals.length,active:active.length,completed:goals.filter(g=>g.status==='completed').length,overdue:active.filter(g=>g.targetDate&&g.targetDate<today).length,milestones:goals.reduce((n,g)=>n+(g.milestones||[]).length,0),milestonesDone:goals.reduce((n,g)=>n+(g.milestones||[]).filter(m=>m.done).length,0)}},'Goals loaded');
  } catch(e){console.error('[OWNER GOALS]',e.message);return failure(res,'Unable to load your goals',500);}
};
exports.create = async (req,res) => {
  const title=cleanText(req.body.title,120), description=cleanText(req.body.description,700), category=categories.includes(req.body.category)?req.body.category:'other', targetDate=req.body.targetDate||null;
  if(!title || (targetDate&&!validDate(targetDate))) return failure(res,'Enter a goal title and a valid target date');
  try {const ref=root(req.user.uid).doc();const record={title,description,category,targetDate,status:'not_started',progress:0,milestones:[],archived:false,createdAt:stamp(),updatedAt:stamp()};await ref.create(record);return success(res,{id:ref.id,title,description,category,targetDate,status:'not_started',progress:0,milestones:[],archived:false},'Goal created',201);}catch(e){console.error('[OWNER GOAL CREATE]',e.message);return failure(res,'Unable to create goal',500);}
};
exports.update = async (req,res) => {
  const id=cleanText(req.params.goalId,120), status=req.body.status, progress=Number(req.body.progress);
  if(!id || (status!==undefined&&!statuses.includes(status)) || (req.body.progress!==undefined&&(!Number.isInteger(progress)||progress<0||progress>100))) return failure(res,'Choose a valid status and progress from 0 to 100');
  try {const ref=root(req.user.uid).doc(id), snap=await ref.get();if(!snap.exists||snap.data().archived) return failure(res,'Goal not found',404);const patch={updatedAt:stamp()};if(status!==undefined)patch.status=status;if(req.body.progress!==undefined)patch.progress=progress;if(status==='completed')patch.progress=100;await ref.update(patch);return success(res,{id,...patch},'Goal updated');}catch(e){console.error('[OWNER GOAL UPDATE]',e.message);return failure(res,'Unable to update goal',500);}
};
exports.addMilestone = async (req,res) => {
  const id=cleanText(req.params.goalId,120), title=cleanText(req.body.title,120);if(!id||!title)return failure(res,'Enter a milestone title');
  try {const ref=root(req.user.uid).doc(id);let result;await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists||snap.data().archived)throw new Error('GOAL_NOT_FOUND');const data=snap.data(), milestones=Array.isArray(data.milestones)?data.milestones:[];if(milestones.length>=40)throw new Error('MILESTONE_LIMIT');const milestone={id:require('crypto').randomUUID(),title,done:false,createdAt:new Date().toISOString()};milestones.push(milestone);const progress=Math.round(milestones.filter(m=>m.done).length/milestones.length*100);tx.update(ref,{milestones,progress,status:data.status==='completed'?'in_progress':data.status,updatedAt:stamp()});result={id:milestone.id,title,done:false,progress};});return success(res,result,'Milestone added',201);}catch(e){if(e.message==='GOAL_NOT_FOUND')return failure(res,'Goal not found',404);if(e.message==='MILESTONE_LIMIT')return failure(res,'A goal can have up to 40 milestones');console.error('[OWNER MILESTONE ADD]',e.message);return failure(res,'Unable to add milestone',500);}
};
exports.toggleMilestone = async (req,res) => {
  const id=cleanText(req.params.goalId,120), mid=cleanText(req.params.milestoneId,120);if(!id||!mid)return failure(res,'Invalid milestone');
  try {const ref=root(req.user.uid).doc(id);let result;await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists||snap.data().archived)throw new Error('GOAL_NOT_FOUND');const data=snap.data(), milestones=Array.isArray(data.milestones)?data.milestones:[], item=milestones.find(m=>m.id===mid);if(!item)throw new Error('MILESTONE_NOT_FOUND');item.done=!item.done;const progress=milestones.length?Math.round(milestones.filter(m=>m.done).length/milestones.length*100):0;const status=progress===100?'completed':progress>0?'in_progress':'not_started';tx.update(ref,{milestones,progress,status,updatedAt:stamp()});result={id:mid,done:item.done,progress,status};});return success(res,result,'Milestone updated');}catch(e){if(e.message==='GOAL_NOT_FOUND')return failure(res,'Goal not found',404);if(e.message==='MILESTONE_NOT_FOUND')return failure(res,'Milestone not found',404);console.error('[OWNER MILESTONE UPDATE]',e.message);return failure(res,'Unable to update milestone',500);}
};
exports.archive = async (req,res) => {const id=cleanText(req.params.goalId,120);if(!id)return failure(res,'Invalid goal');try{const ref=root(req.user.uid).doc(id),snap=await ref.get();if(!snap.exists)return failure(res,'Goal not found',404);await ref.update({archived:true,updatedAt:stamp()});return success(res,{id},'Goal archived');}catch(e){console.error('[OWNER GOAL ARCHIVE]',e.message);return failure(res,'Unable to archive goal',500);}};
