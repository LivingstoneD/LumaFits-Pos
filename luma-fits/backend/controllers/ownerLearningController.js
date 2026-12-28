'use strict';
const { db, admin } = require('../config/firebase');
const { success, failure } = require('../utils/response');
const { validDate, cleanText } = require('../utils/ownerFinanceValidation');
const userRoot = (uid) => db.collection('ownerPersonal').doc('v1').collection('users').doc(uid);
const courses = (uid) => userRoot(uid).collection('learningCourses');
const assignments = (uid) => userRoot(uid).collection('learningAssignments');
const sessions = (uid) => userRoot(uid).collection('learningSessions');
const projects = (uid) => userRoot(uid).collection('learningProjects');
const serialize = (doc) => ({ id: doc.id, ...doc.data() });
const stamp = () => admin.firestore.FieldValue.serverTimestamp();

exports.getOverview = async (req, res) => {
  try {
    const uid = req.user.uid;
    const [courseSnap, assignmentSnap, sessionSnap, projectSnap] = await Promise.all([
      courses(uid).where('active', '==', true).limit(100).get(),
      assignments(uid).orderBy('dueDate', 'asc').limit(250).get(),
      sessions(uid).orderBy('date', 'desc').limit(500).get(),
      projects(uid).where('active', '==', true).limit(100).get(),
    ]);
    const courseList = courseSnap.docs.map(serialize);
    const assignmentList = assignmentSnap.docs.map(serialize);
    const sessionList = sessionSnap.docs.map(serialize);
    const projectList = projectSnap.docs.map(serialize);
    const now = new Date();
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]));
    const monthPrefix = `${parts.year}-${parts.month}`;
    const monthSessions = sessionList.filter(s => String(s.date || '').startsWith(monthPrefix));
    const minutesThisMonth = monthSessions.reduce((n, s) => n + (Number(s.minutes) || 0), 0);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(now);
    const openAssignments = assignmentList.filter(a => a.status !== 'completed');
    const upcoming = openAssignments.filter(a => a.dueDate >= today).slice(0, 6);
    const overdue = openAssignments.filter(a => a.dueDate < today).length;
    return success(res, {
      courses: courseList,
      assignments: assignmentList.slice(0, 100),
      sessions: sessionList.slice(0, 30),
      projects: projectList,
      summary: {
        courseCount: courseList.length,
        openAssignments: openAssignments.length,
        overdueAssignments: overdue,
        studyHoursThisMonth: Math.round(minutesThisMonth / 6) / 10,
        studyMinutesThisMonth: minutesThisMonth,
        activeProjects: projectList.filter(p => p.status !== 'completed').length,
        upcomingAssignments: upcoming,
      },
    });
  } catch (err) {
    console.error('[OWNER LEARNING OVERVIEW]', err.message);
    return failure(res, 'Unable to load your learning dashboard', 500);
  }
};

exports.createCourse = async (req, res) => {
  const name = cleanText(req.body.name, 100);
  const provider = cleanText(req.body.provider, 80);
  const term = cleanText(req.body.term, 60);
  const courseCode = cleanText(req.body.courseCode, 30);
  if (!name) return failure(res, 'Enter a course name');
  try {
    const ref = courses(req.user.uid).doc();
    const record = { name, provider, term, courseCode, active: true, createdAt: stamp(), updatedAt: stamp() };
    await ref.create(record);
    return success(res, { id: ref.id, name, provider, term, courseCode, active: true }, 'Course added', 201);
  } catch (err) { console.error('[OWNER COURSE CREATE]', err.message); return failure(res, 'Unable to add course', 500); }
};

exports.createAssignment = async (req, res) => {
  const title = cleanText(req.body.title, 140);
  const courseId = cleanText(req.body.courseId, 120);
  const dueDate = req.body.dueDate;
  const type = ['assignment', 'discussion', 'quiz', 'exam', 'reading', 'other'].includes(req.body.type) ? req.body.type : 'assignment';
  const notes = cleanText(req.body.notes, 1000);
  if (!title || !validDate(dueDate)) return failure(res, 'Enter an assignment title and valid due date');
  try {
    if (courseId) {
      const courseSnap = await courses(req.user.uid).doc(courseId).get();
      if (!courseSnap.exists || !courseSnap.data().active) return failure(res, 'Choose an active course', 404);
    }
    const ref = assignments(req.user.uid).doc();
    const record = { title, courseId, type, dueDate, notes, status: 'pending', createdAt: stamp(), updatedAt: stamp() };
    await ref.create(record);
    return success(res, { id: ref.id, title, courseId, type, dueDate, notes, status: 'pending' }, 'Deadline added', 201);
  } catch (err) { console.error('[OWNER ASSIGNMENT CREATE]', err.message); return failure(res, 'Unable to add deadline', 500); }
};

exports.updateAssignment = async (req, res) => {
  const id = cleanText(req.params.assignmentId, 120);
  const status = req.body.status;
  if (!id || !['pending', 'in_progress', 'completed'].includes(status)) return failure(res, 'Choose a valid assignment status');
  try {
    const ref = assignments(req.user.uid).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return failure(res, 'Deadline not found', 404);
    await ref.update({ status, completedAt: status === 'completed' ? stamp() : null, updatedAt: stamp() });
    return success(res, { id, status }, 'Deadline status updated');
  } catch (err) { console.error('[OWNER ASSIGNMENT UPDATE]', err.message); return failure(res, 'Unable to update deadline', 500); }
};

exports.createSession = async (req, res) => {
  const date = req.body.date;
  const minutes = Number(req.body.minutes);
  const category = ['university', 'programming', 'project', 'reading', 'other'].includes(req.body.category) ? req.body.category : 'other';
  const title = cleanText(req.body.title, 120);
  const notes = cleanText(req.body.notes, 500);
  if (!validDate(date) || !Number.isInteger(minutes) || minutes < 1 || minutes > 720 || !title) return failure(res, 'Enter a valid date, session title and duration (1–720 minutes)');
  try {
    const ref = sessions(req.user.uid).doc();
    await ref.create({ date, minutes, category, title, notes, createdAt: stamp() });
    return success(res, { id: ref.id, date, minutes, category, title, notes }, 'Study session recorded', 201);
  } catch (err) { console.error('[OWNER STUDY SESSION]', err.message); return failure(res, 'Unable to record study session', 500); }
};

exports.createProject = async (req, res) => {
  const name = cleanText(req.body.name, 120);
  const description = cleanText(req.body.description, 700);
  const category = ['programming', 'university', 'portfolio', 'other'].includes(req.body.category) ? req.body.category : 'programming';
  const status = ['not_started', 'in_progress', 'completed', 'paused'].includes(req.body.status) ? req.body.status : 'not_started';
  const targetDate = req.body.targetDate && req.body.targetDate !== '' ? req.body.targetDate : null;
  if (!name || (targetDate && !validDate(targetDate))) return failure(res, 'Enter a project name and valid target date');
  try {
    const ref = projects(req.user.uid).doc();
    await ref.create({ name, description, category, status, targetDate, active: true, createdAt: stamp(), updatedAt: stamp() });
    return success(res, { id: ref.id, name, description, category, status, targetDate, active: true }, 'Project added', 201);
  } catch (err) { console.error('[OWNER PROJECT CREATE]', err.message); return failure(res, 'Unable to add project', 500); }
};

exports.updateProject = async (req, res) => {
  const id = cleanText(req.params.projectId, 120);
  const status = req.body.status;
  if (!id || !['not_started', 'in_progress', 'completed', 'paused'].includes(status)) return failure(res, 'Choose a valid project status');
  try {
    const ref = projects(req.user.uid).doc(id);
    const snap = await ref.get();
    if (!snap.exists || !snap.data().active) return failure(res, 'Project not found', 404);
    await ref.update({ status, updatedAt: stamp() });
    return success(res, { id, status }, 'Project status updated');
  } catch (err) { console.error('[OWNER PROJECT UPDATE]', err.message); return failure(res, 'Unable to update project', 500); }
};
