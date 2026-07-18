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

## What's stubbed or not yet built

This brief describes a very large system. To give you a genuinely working foundation rather than thousands of lines of unverified boilerplate, these pieces are **not yet implemented** and are the natural next phase:

- `expenses.html`, `reports.html`, `withdrawals.html` (admin approval UI), `staff.html`, `settings.html`, `notifications.html` — the backend routes for all of these already exist and work; only the frontend pages are missing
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

## Architecture notes
- MVC-ish structure: `routes/` → `controllers/` → Firestore directly (no separate service layer was needed yet at this size; extract one if controllers grow past a few hundred lines each).
- All money-and-stock-affecting writes (`createSale`, `adjustStock`, `updateDeliveryStatus`, `transferStock`) use Firestore transactions so concurrent requests can't cause stock or commission drift.
- RBAC is enforced twice: `requireRole()` middleware per route, and `scopeToOwnBranch` logic inline in controllers so non-super-admins can never read/write another branch's data.
