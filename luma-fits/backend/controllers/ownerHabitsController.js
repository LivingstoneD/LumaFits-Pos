'use strict';
const { db, admin } = require('../config/firebase');
const { success, failure } = require('../utils/response');
const { validDate, cleanText } = require('../utils/ownerFinanceValidation');
const root = (uid) => db.collection('ownerPersonal').doc('v1').collection('users').doc(uid);
const habits = (uid) => root(uid).collection('habits');
const logs = (uid) => root(uid).collection('habitDailyLogs');
const validAreas = ['spirituality','health','school','programming','business','personal','discipline'];
const serialize = (doc) => ({ id: doc.id, ...doc.data() });

exports.getDay = async (req, res) => {
  const date = req.query.date;
  if (!validDate(date)) return failure(res, 'Enter a valid date');
  try {
    const [habitSnap, logSnap] = await Promise.all([
      habits(req.user.uid).where('active','==',true).limit(100).get(),
      logs(req.user.uid).doc(date).get(),
    ]);
    const items = habitSnap.docs.map(serialize).sort((a,b) => { const at=a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0; const bt=b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0; return at-bt; });
    const log = logSnap.exists ? logSnap.data() : {};
    const checks = log.checks || {};
    return success(res, { date, habits: items.map(h => ({...h, completed: checks[h.id] === true})), review: log.review || {wins:'',challenge:'',tomorrow:''}, summary: {total:items.length, completed:items.filter(h=>checks[h.id]===true).length} });
  } catch (err) {
    console.error('[OWNER HABITS DAY]', err.message);
    return failure(res, 'Unable to load your daily habits', 500);
  }
};

exports.createHabit = async (req, res) => {
  const title = cleanText(req.body.title, 70);
  const area = cleanText(req.body.area, 30);
  const frequency = req.body.frequency === 'weekly' ? 'weekly' : 'daily';
  if (!title) return failure(res, 'Enter a habit name');
  if (!validAreas.includes(area)) return failure(res, 'Choose a valid habit area');
  try {
    const ref = habits(req.user.uid).doc();
    const record = { title, area, frequency, active:true, createdAt:admin.firestore.FieldValue.serverTimestamp(), updatedAt:admin.firestore.FieldValue.serverTimestamp() };
    await ref.create(record);
    return success(res, {id:ref.id,title,area,frequency,active:true}, 'Habit created', 201);
  } catch (err) {
    console.error('[OWNER HABIT CREATE]', err.message);
    return failure(res, 'Unable to create habit', 500);
  }
};

exports.updateHabit = async (req, res) => {
  const id = cleanText(req.params.habitId, 120);
  const title = cleanText(req.body.title, 70);
  const area = cleanText(req.body.area, 30);
  if (!id || !title || !validAreas.includes(area)) return failure(res, 'Enter a valid habit name and area');
  try {
    const ref = habits(req.user.uid).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return failure(res, 'Habit not found', 404);
    await ref.update({title, area, updatedAt:admin.firestore.FieldValue.serverTimestamp()});
    return success(res, {id,title,area}, 'Habit updated');
  } catch (err) {
    console.error('[OWNER HABIT UPDATE]', err.message);
    return failure(res, 'Unable to update habit', 500);
  }
};

exports.archiveHabit = async (req, res) => {
  const id = cleanText(req.params.habitId, 120);
  try {
    const ref = habits(req.user.uid).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return failure(res, 'Habit not found', 404);
    await ref.update({active:false, archivedAt:admin.firestore.FieldValue.serverTimestamp()});
    return success(res, {id}, 'Habit archived');
  } catch (err) {
    console.error('[OWNER HABIT ARCHIVE]', err.message);
    return failure(res, 'Unable to archive habit', 500);
  }
};

exports.checkIn = async (req, res) => {
  const id = cleanText(req.params.habitId, 120);
  const date = req.body.date;
  const completed = req.body.completed;
  if (!id || !validDate(date) || typeof completed !== 'boolean') return failure(res, 'Invalid habit check-in');
  try {
    const habitSnap = await habits(req.user.uid).doc(id).get();
    if (!habitSnap.exists || !habitSnap.data().active) return failure(res, 'Active habit not found', 404);
    await logs(req.user.uid).doc(date).set({checks:{[id]:completed}, updatedAt:admin.firestore.FieldValue.serverTimestamp()}, {merge:true});
    return success(res, {id,date,completed}, 'Daily check-in saved');
  } catch (err) {
    console.error('[OWNER HABIT CHECKIN]', err.message);
    return failure(res, 'Unable to save check-in', 500);
  }
};

exports.saveReview = async (req, res) => {
  const date = req.body.date;
  if (!validDate(date)) return failure(res, 'Enter a valid review date');
  const review = { wins:cleanText(req.body.wins,500), challenge:cleanText(req.body.challenge,500), tomorrow:cleanText(req.body.tomorrow,500) };
  try {
    await logs(req.user.uid).doc(date).set({review,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
    return success(res, {date,review}, 'Daily review saved');
  } catch (err) {
    console.error('[OWNER DAILY REVIEW]', err.message);
    return failure(res, 'Unable to save daily review', 500);
  }
};
