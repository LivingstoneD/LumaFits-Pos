# Luma Fits — POS & Business Management System

A boutique-styled Point of Sale and business management system: Node/Express + Firebase backend, vanilla HTML/CSS/JS frontend, built for deployment on Render.

## What's fully built and working

**Backend (`/backend`)** — real, working REST API:
- Firebase Admin auth verification + Firestore-backed RBAC (`super_admin`, `manager`, `salesperson`, `accountant`) with branch scoping
- **Auth**: admin-created staff accounts, profile, bank details, enable/disable users
- **Products/Inventory**: create/edit/soft-delete, auto SKU + EAN-13-style barcode generation, barcode lookup, stock in/out with atomic Firestore transactions, inventory history log, stock value / expected profit / margin summary
- **Sales**: full checkout in one Firestore transaction (stock deduction, cost/profit calc, commission calc, receipt numbering), split/multiple payment methods, delivery-status-driven commission rules (picked up = earned instantly, pending delivery = earned on delivery, cancelled = stock reversed + commission voided)
- **Customers**: profile + measurements + preferences + loyalty points (auto-awarded 1pt/₦100), redemption, purchase history
- **Expenses**: categorized, with daily/weekly/monthly rollups
- **Commissions & Withdrawals**: salesperson earned/pending summary, withdrawal requests, admin/accountant approval flow
- **Dashboard/Reports**: today/week/month/year sales, revenue, gross/net profit, stock value, low stock, pending deliveries/withdrawals, top products, top salespersons, daily trend series for charts
- **Branches**: create branches, transfer stock between branches
- **Notifications**: role-targeted notification records (withdrawal requests, etc.)
- Security middleware: Helmet, rate limiting, CORS locked to your frontend URL, audit logging on sensitive actions, input validation on every write route

**Frontend (`/frontend`)** — real, working pages:
- Premium "boutique tailoring" theme (ink black + champagne gold, Fraunces + Inter, a stitched-seam motif used as the signature visual element), full dark mode, responsive down to mobile with a collapsible sidebar
- `index.html` — login (Firebase Auth)
- `dashboard.html` — stat cards, revenue/profit trend chart, top products chart, top salespersons, attention list, role-aware
- `inventory.html` — searchable/filterable product table, add-product modal, quick stock in/out, live camera barcode scanning (html5-qrcode)
- `sales.html` — full POS: product picker, barcode scan-to-cart, cart with qty controls, discount/tax, customer selection, delivery status, payment method, checkout, receipt confirmation
- `customers.html` — customer table with search, add-customer modal with measurements
- `commissions.html` — salesperson earnings summary, withdrawal request form, bank details form, withdrawal history
- `staff.html` — super_admin creates manager/salesperson/accountant/super_admin accounts, assigns branch, search/filter by role, enable/disable accounts (manager role: read-only view)
- `withdrawals.html` — super_admin/accountant review all withdrawal requests, filter by status, approve/reject with an optional note, running totals

## What's stubbed or not yet built

This brief describes a very large system. To give you a genuinely working foundation rather than thousands of lines of unverified boilerplate, these pieces are **not yet implemented** and are the natural next phase:

- `expenses.html`, `reports.html`, `settings.html`, `notifications.html` — the backend routes for all of these already exist and work; only the frontend pages are missing
- PDF/Excel/CSV report export
- Receipt PDF generation + WhatsApp share + print-formatted receipt template
- QR code payment generation (Firestore field exists on `payments`; actual QR image generation isn't wired up)
- Offline mode with local storage + background sync
- Push/in-app real-time notification delivery (records are created server-side; there's no listener/socket layer yet)
- Firebase Storage image upload flow for product photos (field exists, upload UI doesn't)
- Multi-branch switcher UI on the dashboard (backend already supports `branchId` filtering)

## Setup

### 1. Firebase project
1. Create a Firebase project → enable **Authentication** (Email/Password) and **Firestore** (production mode) and **Storage**.
2. Generate a service account key: Project Settings → Service Accounts → Generate new private key.
3. Deploy `firestore.rules` (`firebase deploy --only firestore:rules`) — it locks Firestore to backend-only access via the Admin SDK.
4. Create your first `super_admin` manually: add a user in Firebase Auth, then add a matching document in Firestore under `users/{uid}` with `{ role: "super_admin", fullName, email }`. Every subsequent user can be created through the app's `/api/auth/create-user` endpoint.

### 2. Backend
```
cd backend
cp .env.example .env   # fill in your Firebase service account values
npm install
npm run dev
```

### 3. Frontend
Edit `frontend/js/firebase-config.js` with your Firebase **web app** config (Project Settings → General → Your apps), and `frontend/js/api.js` with your backend's URL. Then open `frontend/index.html` with any static server (e.g. `npx serve frontend`).

### 4. Deploy to Render
`render.yaml` defines both services (backend Web Service + frontend Static Site). Push this repo to GitHub, then in Render: New → Blueprint → point at the repo. Fill in the Firebase env vars it asks for.

## Phase 3 — bug fixes and new features (this round)

**Fixed:**
- **Inventory invisibility bug**: products created by a super_admin without an explicit branch saved with `branchId: null`, so branch-scoped staff never saw them. The backend now requires a branch on creation, and the Add Product form has a branch selector for super_admin.
- **Withdrawal fraud gap**: the backend now recomputes a salesperson's real withdrawable balance server-side on every request and rejects anything over that amount or when the balance is zero — this can no longer be bypassed by manipulating the frontend.
- **Sidebar not closing on mobile**: rebuilt with a proper open/close state, a tap-outside overlay, and a close (✕) button — `toggleSidebar()` / `closeSidebar()` in `ui.js`.
- **Mobile input zoom**: inputs now use 16px font size on mobile breakpoints (anything smaller triggers iOS Safari's auto-zoom-on-focus).
- Inventory nav item removed for salespeople (page also self-guards if visited directly).

**New:**
- **Store account & branding** (`settings.html` → Store Details card, super_admin + accountant): store name, address, logo, and bank account — shown to customers/staff when "Transfer" is selected at checkout, and printed on receipts.
- **Real printable receipts** (`sales.html`): store logo/name/address, receipt number, date/time, itemized list, customer name, salesperson name, payment method, totals — styled for both screen and `@media print`.
- **Product variants + images** (`inventory.html`): one "Add Product" submission can create multiple colour/size/quantity variants in one go, each with its own optional photo uploaded to Firebase Storage. Thumbnails now show in the inventory table.
- **Forced password change on first login**: accounts created by an admin get `mustChangePassword: true`; on next login the user is blocked behind a modal until they set their own password (uses Firebase client `updatePassword` + a backend flag clear).
- **OTP-gated bank detail updates** (`commissions.html`): a salesperson must request a 6-digit email code before bank details can be changed. Requires SMTP env vars (see below) — until configured, the "Send Verification Code" button will show a clear error rather than fail silently.

### New setup required for this round

**1. SMTP (for OTP emails)** — add to your backend's Render environment variables:
```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-sending-address@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM=Luma Fits <your-sending-address@gmail.com>
```
Any SMTP provider works. For Gmail, you need an **App Password** (not your normal password) — generate one at [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords) (requires 2-Step Verification enabled first). Free alternatives with generous limits: Brevo, Resend.

**2. Firebase Storage security rules** — deploy `firebase-storage.rules` so image uploads actually work: Firebase Console → Storage → Rules tab → paste the contents of `firebase-storage.rules` → Publish. Without this, every image/logo upload will fail with a permission error.

**3. Existing products with `branchId: null`** — any product added before this fix needs a one-time repair. Easiest path: open Firestore Console → `products` collection → for each doc with an empty `branchId`, manually set it to the correct branch's document ID (found in the `branches` collection).

- MVC-ish structure: `routes/` → `controllers/` → Firestore directly (no separate service layer was needed yet at this size; extract one if controllers grow past a few hundred lines each).
- All money-and-stock-affecting writes (`createSale`, `adjustStock`, `updateDeliveryStatus`, `transferStock`) use Firestore transactions so concurrent requests can't cause stock or commission drift.
- RBAC is enforced twice: `requireRole()` middleware per route, and `scopeToOwnBranch` logic inline in controllers so non-super-admins can never read/write another branch's data.

## Phase 4 — commission/reports/notifications fixes (latest round)

**Fixed:**
- **Commission page crashing with a 500 error**: the withdrawable-balance query combined an equality filter with a Firestore `where(status,'in',[...])` filter — that combination needs a composite index that was never created. Rewrote it to filter status in JS instead, so no index is required.
- **Salespeople earning ₦0 commission on every sale**: there was simply no UI anywhere to set a salesperson's commission rate, so `commissionProfile` was always null and every sale computed 0 commission. Fixed via Staff page → "Commission" button per salesperson → set percentage-of-profit or fixed-per-item.
- **Reports and Notifications pages "not working"**: they were linked in the sidebar but the actual pages were never built — now they exist (`reports.html`, `notifications.html`).
- **Notification bell not functioning for anyone**: it linked to a page that didn't exist, and there was no logic generating notifications for regular events. Now: new sales and low/out-of-stock trigger notifications to super_admin/manager; withdrawal requests notify super_admin/accountant; a withdrawal being approved/rejected notifies that specific salesperson. The bell badge now reflects real unread counts, for every role.

**New:**
- **Reports** (`reports.html`, super_admin/manager/accountant): period buttons (Today/Week/Month/Year) or a custom date range, summary cards, top products/salespersons, a sales table, an expenses table (accountant/super_admin only), and CSV / Excel (via SheetJS) / Print-to-PDF export.
  - **Known limitation**: the underlying `/sales` endpoint currently returns only the most recent 200 sales, so a report on a very active, long-running store may undercount older periods. Fine for a store just starting out; flag this to me later if you need it to cover full history.
- **Commission rate assignment** (`staff.html`): super_admin sets each salesperson's rate (percentage of profit per sale, or a fixed amount per item sold) via a "Commission" button in the staff table; current rate shown inline, with a warning if none is set yet.
- **Goods worth / profit restricted to super_admin**: Stock Value, Expected Profit, Profit Margin (Inventory page), and Net Profit / Stock Value / the profit line on the dashboard trend chart are now stripped out server-side for anyone who isn't super_admin — not just hidden in the UI, so it can't be seen via the network tab either. Managers/accountants/salespeople still see stock counts and low-stock flags, just not the money figures.
- **Availability badges**: products now show "In Store" (green) or "Pre-order" (amber) based on current quantity, visible on both the Inventory table and the POS product picker, so a salesperson can see at a glance whether something can go out immediately.
  - **Note**: this is informational only in this version — a product at 0 stock still can't be added to the cart (the backend still blocks overselling). Turning "Pre-order" into an actual sellable backorder state (oversell + auto-flag as pending delivery) is a bigger change to the sale logic; let me know if you want that built next.
- **Mobile POS card polish**: product cards now show the availability badge, stack 2-per-row on small screens, and have larger tap targets.

## Phase 5 — commission audit tools, sales history, and a systemic query bug (latest round)

**Fixed — a recurring Firestore bug swept across the whole backend:**
The commission page error came back because the *same class* of bug (a Firestore query combining an equality filter with `orderBy`, or an equality filter with a range filter, on two different fields — which needs a composite index that was never created) existed in several other places that just hadn't been hit yet: withdrawal listing, customer purchase history, product stock history, expense listing, and the dashboard trend chart. All of these have been rewritten to filter/sort in JavaScript instead of relying on Firestore composite indexes. This should be the last time this specific error shows up.

**New:**
- **Commission Overview** (`withdrawals.html`, super_admin only): a table of every salesperson's earned commission, pending commission, amount already withdrawn, pending withdrawal requests, and current withdrawable balance — filterable by date range. Built specifically so you can audit and catch anything that looks wrong (e.g. a withdrawal that shouldn't have been possible).
- **Sales History with receipt reprint** (`sales-history.html`, all roles): salespeople see their own sales from the last 30 days; super_admin/manager/accountant see full history with no time limit. Every row has a "Reprint" button that opens the same receipt template used at checkout and triggers print.
- `listSales` now also accepts `from`/`to` query params for explicit date-range filtering, used by both Sales History and Reports.

**Known limitation carried over:** "full history" for admin roles is currently capped at 5,000 most recent sales (salespeople capped at 500 within their 30-day window) to keep a single response reasonable — not a real limit for a store this size, but worth knowing if you scale up significantly.

## Phase 6 — delivery status management, pre-order, inventory editing, commission backfill (latest round)

**New:**
- **Delivery status management** (`sales-history.html`, super_admin/manager): "Update Status" button per sale. Cancelled is only allowed while a sale is still pending delivery; Returned is only allowed after a sale was picked up or delivered (these are treated as genuinely different situations). Both reverse stock and zero out the commission, record who changed it and when, accept an optional note, and notify the salesperson who made the sale — visible to them on their own Sales History row.
- **Explicit Pre-order toggle** on product creation/edit (`inventory.html`): a product can now be marked Pre-order regardless of current stock. Pre-order items can actually be added to the cart and sold even at 0 stock — the sale automatically gets forced to "pending delivery" status for that transaction (a pre-order can't be marked "picked up," since nothing is in hand yet).
- **Inventory editing** — this was a real gap: there was no way to fix a typo or update pricing on an existing product. `inventory.html` now has an Edit button per row (name, category, brand, supplier, colour, size, prices, min stock, availability, and photo — quantity is intentionally excluded, use Stock In/Out instead so the audit log stays accurate).
- **Commission backfill** (`withdrawals.html`, super_admin, inside Commission Overview): "Recalculate Missing Commissions" — scans every past sale for ones with no commission recorded (typically because the salesperson's rate was set after the sale happened) and retroactively computes and records it, respecting the sale's current delivery status for earned-vs-pending. This is the fix for "pickup commission not withdrawable" — it was accruing correctly going forward, but sales made before a rate existed had nothing to backfill until now.
- **Notification bell now visibly demands attention**: pulses red and gently shakes when there's anything unread, for every role.

**Data model note:** products now have an `availability` field (`in_store` | `pre_order`). Existing products created before this change don't have it set — the UI falls back to guessing from current stock quantity for those, but it's worth going into Inventory → Edit on your existing pre-orderable items to set this explicitly.

## Phase 7 — image uploads via Cloudinary + managed categories with POS browsing (latest round)

**New:**
- **Image uploads switched to Cloudinary** (free tier, no card required) since Firebase Storage now needs a paid plan. Used for product photos, category photos, and the store logo. **Setup required** — see `frontend/js/cloudinary-config.js` for a 2-minute walkthrough (free account → copy Cloud name → create an unsigned upload preset → paste both into that file). Until configured, uploads show a clear error instead of failing silently.
- **Categories are now a managed entity**, not free text: super_admin and manager can create/edit/delete them from **Settings → Categories**, each with an optional photo. The product form's category field is now a dropdown drawing from this list (with a quick "+ New" inline option right from Inventory too).
- **POS home screen redesigned around categories**: salespeople now see category cards (with photos) first — tap one to see the products inside it, illustrated with each product's photo so it's easy to recognize items at a glance without relying on names alone. A "← All Categories" button goes back; the search bar still searches everything regardless of which category you're browsing.
- **Settings access opened up for manager** (previously super_admin/accountant only) — but scoped: manager only sees the Categories section, not Branches, Stock Transfer, or the store's bank account details.

**Note:** deleting a category doesn't touch existing products — a product's category is stored as its own text value, so removing a category just stops it appearing as a choice for *new* products.

## Phase 7 — installable web app (PWA) + expense category (latest round)

**New:**
- **Installable directly from the browser, no app store needed.** Added `manifest.json`, `service-worker.js`, and generated app icons (`frontend/icons/`) matching the ink/gold brand. On Android/Chrome, an "Install App" button appears in the top bar once the browser is ready to offer it; on desktop Chrome/Edge, an install icon appears in the address bar. On iPhone, Safari has no automatic install prompt at all (an Apple platform limitation, not something any app can bypass) — so the same "Install App" button instead opens a short instruction modal: *tap Share → Add to Home Screen*.
- Added a new expense category: **Store Goods Purchase**, for restocking inventory — separate from Packaging/Rent/etc. Shows in both the Record Expense form and the category filter, with its own color in the by-category chart.

**Deployment note specific to this round:** the service worker registers at `/service-worker.js` (root path). This works as-is on Render static sites since the whole `frontend/` folder is served from the root — no extra Render configuration needed. If you ever move hosting providers, just confirm `service-worker.js` and `manifest.json` are reachable at the site's root, not nested under a subfolder.

**Icons**: currently a simple gold/ink diamond emblem generated to match the brand quickly. If you want a proper custom logo instead (e.g. incorporating your actual store logo once you have one), send it over and I'll regenerate the icon set from it.

## Offline checkout development status

See `PHASE-2-OFFLINE-FOUNDATION.md` for the current IndexedDB queue-and-sync implementation, known limitations, and required staging test plan. Offline checkout is still a development checkpoint and must not be treated as production-ready until the documented integration and device tests pass.
