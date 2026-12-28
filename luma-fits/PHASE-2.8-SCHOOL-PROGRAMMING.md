# Phase 2.8 — School & Programming Tracker

## Included
- Owner-only learning dashboard with monthly study hours, open/overdue deadlines, course count and active project count.
- Course register with institution/provider, course code and term.
- Assignment/deadline register for assignments, discussions, quizzes, exams, readings and other tasks; optional course association; pending → in progress → completed workflow.
- Study-session log with date, category, duration (1–720 minutes), title and notes.
- Programming/portfolio project register with category, optional target date, description and status workflow.
- Upcoming deadline view and recent study history.
- Responsive mobile layouts, modern cards, wrapped long text, stacked form controls and touch-friendly actions.

## API
All endpoints are mounted under `/api/owner` and inherit verified Firebase authentication, `OWNER_UID` enforcement and private no-store response headers.
- `GET /learning/overview`
- `POST /learning/courses`
- `POST /learning/assignments`
- `PUT /learning/assignments/:assignmentId`
- `POST /learning/sessions`
- `POST /learning/projects`
- `PUT /learning/projects/:projectId`

## Storage
Data is stored only beneath `ownerPersonal/v1/users/{verified-owner-uid}` in the `learningCourses`, `learningAssignments`, `learningSessions` and `learningProjects` subcollections. No LumaFits business collections are used.

## Deployment
Deploy the complete project. No new environment variable is required; retain the existing `OWNER_UID` value on the backend. After deployment, sign in as owner and open Control Centre → School & Programming. Test that a non-owner receives HTTP 403 from `/api/owner/learning/overview`.

## Validation
Run `npm test` in `backend`. Run `node --check` on the new controller and inspect inline scripts in `school.html`. Static checks do not replace live Firebase/Render integration tests.
