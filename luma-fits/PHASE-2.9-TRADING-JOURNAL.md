# Phase 2.9 — Owner Trading Journal

Adds an owner-only trading journal under `/api/owner/trading`.

## Features
- Create personal, demo, prop-firm and evaluation accounts.
- Select an account currency independently: USD, NGN, EUR, GBP, CAD, AUD, JPY, CHF or ZAR.
- Store account starting balance, provider and notes.
- Record instrument, buy/sell direction, date, setup, timeframe, entry/exit, SL/TP, risk, net P/L, outcome, rule adherence, notes, lesson and optional screenshot URL.
- Performance summaries are grouped by currency. No automatic FX conversion or cross-currency addition is performed.
- Mobile-first cards, wrapping labels and responsive forms.

## Security and data
All routes are mounted behind the owner router's Firebase `authenticate` and exact `OWNER_UID` `requireOwner` middleware. Records are stored under `ownerPersonal/v1/users/{uid}/tradingAccounts` and `tradingTrades`. Responses inherit private no-store headers. The service worker caches only the static page shell, never API responses.

## Important accounting behavior
P/L and risk amounts are interpreted in the selected account's currency. Enter net P/L as a positive number for profit and negative number for loss. Cross-currency totals are intentionally not combined. FX conversion is not automatic; if desired later, it should be recorded with the rate and conversion date rather than silently changing historical results.

## Verification
Run `npm test` in `backend` and deploy to a staging Render service with Firebase configured. Verify owner access and a staff user's expected 403 response before production use. This change has not been tested against live Firebase or Render.
