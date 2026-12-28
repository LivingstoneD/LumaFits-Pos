# Phase 2.7 — Habits & Daily Review

## Included
- Owner-only daily habit checklist with configurable habit names and focus areas.
- Daily and weekly habit labels.
- Date selector to review and update a previous day's check-ins.
- Daily completion progress and focus-area summary.
- Daily reflection fields: wins, challenges, and tomorrow's priority.
- Edit and archive-ready data model (habits are stored with an active flag; archived records remain in the database).
- Mobile-first responsive cards, wrapped long text, stacked forms, accessible checkboxes, and small-screen layouts.

## API
All endpoints are mounted under `/api/owner` and inherit `authenticate`, `requireOwner`, and private no-store response headers from `ownerRoutes.js`.
- `GET /habits/day?date=YYYY-MM-DD`
- `POST /habits`
- `PUT /habits/:habitId`
- `DELETE /habits/:habitId` (archives; does not hard-delete)
- `POST /habits/:habitId/check-in`
- `PUT /habits/daily-review`

## Storage
Records are stored under `ownerPersonal/v1/users/{verified-owner-uid}/habits` and `habitDailyLogs`. Business collections are not used. Check-ins and reflections are keyed by date. The frontend does not cache API responses; service worker cache version was incremented for the new static page and stylesheet.

## Deployment
No new environment variable is required. Keep the existing `OWNER_UID` configured on the backend. Deploy the full project, sign in as the owner, and open 2027 Control Centre → Habits & daily review. Confirm a non-owner receives a redirect and receives HTTP 403 if they call the API directly.

## Validation
Run `npm test` in `backend`. Syntax checks should also be run with `node --check` on the new controller, routes, and inline page script. Live Firebase/Render integration still requires deployment and owner/staff session testing.
