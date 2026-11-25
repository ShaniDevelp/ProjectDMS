# DMS: Distribution Management System (v1)

A web app for a Pakistani FMCG distributor. It covers the core flow from buying stock to collecting payments:

- **Buying:** Purchase Order → Goods Receipt (GRN) → Purchase Bill → Supplier Payment
- **Selling:** Sales Order (credit-checked) → Sales Invoice (delivers stock + bills) → Sales Return → Receipt
- **Stock:** append-only stock ledger, moving-average cost, batches with first-expiry-first-out (FEFO), van loading (transfers), adjustments
- **Reports:** dashboard, stock balance + expiry, stock ledger, receivables aging, sales by salesperson, customer statement (khata)

Design: [docs/DESIGN.md](docs/DESIGN.md). ERPNext concepts studied: [docs/ERPNEXT_STUDY.md](docs/ERPNEXT_STUDY.md).

## Run locally

Prerequisites: Node 20+, Docker Desktop running.

```bash
cp .env.example .env     # first time only
npm install
npm run db:up            # Postgres 16 on localhost:5434 (dbs: dms, dms_test)
npm run db:migrate       # create tables in dms
npm run db:migrate:test  # create tables in dms_test (for tests)
npm run db:seed          # optional: demo distributor + admin login (WIPES dms)
npx next dev -p 3100     # http://localhost:3100  (sign up at /signup, or use the seeded login)
```

`.env` has two kinds of connection: `DATABASE_URL` (the restricted `dms_app` role the app runs as) and `ADMIN_DATABASE_URL` (owner, used only by migrations). `db:migrate` creates the `dms_app` role and its grants. The app refuses to start queries as a superuser, because that would switch off tenant isolation (see below).

Existing data from before multi-tenancy lives in "Default Distributor" (id 1). Give it a login with `npm run db:create-admin -- you@example.com "a-long-password" 1`.

## Accounts, roles and tenants

- **Distributors are tenants.** Anyone can sign up at `/signup`: that creates a distributor and its first **admin**. Nothing is shared between distributors.
- **Isolation is enforced by Postgres row-level security**, not by remembering a `WHERE` in every query. Every business table has `distributor_id` (filled by a column default) and a policy that only shows rows of the connection's tenant. The tenant is set each time a connection is taken from the pool, from the signed-in user's session (`src/db/index.ts`). No session → no rows. A new table needs `distributor_id` + a policy (copy the `DO` block in `drizzle/0006_multi_tenant_auth.sql`); `tests/auth.test.ts` fails if one is missing.
- **Roles:** `admin`, `salesperson`, `delivery`. Admin has the full app. A **salesperson** gets a small app under `/rep` (home with own numbers, my orders, my shops, new order). They only ever see their own shops and orders, cannot change prices, and every order they place is confirmed at once and shows up in the admin's notifications. Link the login to a salesperson profile in Team & logins, and assign shops to that profile in Setup → Customers. A **delivery man** gets `/delivery`: the stops the admin handed him (Deliveries page → tick orders → Assign), a Start button, and a per-stop form for what was delivered, why anything came back, and the money received. Confirming creates the sales invoice and receipt from the order, so the admin does not have to; goods that did not arrive are not invoiced and stay open on the order. The admin watches it live on `/deliveries` (polls every 8 s). The Deliveries page lists invoices whose goods are not delivered yet (new invoices count as undelivered until delivered, or marked delivered by hand) as well as confirmed orders not invoiced yet; for an invoice stop, goods that came back become a sales return and money taken becomes a receipt against the invoice. Delivery men get an in-app bell (`/api/my-notifications`) when work is assigned or taken back, and everything they do (assigned, started, delivered, not delivered) goes to the admin's bell. Code: `src/server/delivery.ts`, `src/server/notify.ts`. All rep queries live in `src/server/rep.ts`; the rep screens never use the admin actions.
- **Adding staff:** admin opens *Team & logins* → *Add user*. The system makes a one-time link (valid 72 h, single use, only its hash is stored). The admin copies it or shares it on WhatsApp; the person sets their own password. The admin never sees or chooses a password. *Reset password* works the same way; disabling a login signs it out everywhere.
- **Sessions:** random token in an httpOnly cookie, SHA-256 hash in `sessions`, 14-day expiry. Passwords use scrypt. 5 wrong passwords lock a login for 15 minutes; sign-up and login are also rate-limited per IP (`x-forwarded-for`, so run behind a proxy you trust).
- **Every server action and route handler starts with `authorize("admin")`** (`src/server/auth/dal.ts`); `src/proxy.ts` is only a cookie-present redirect, not the security boundary.
- Not built yet: email delivery (invite links are shared by hand), email verification at sign-up, forgot-password by email.

## Checks

```bash
npm run typecheck
npm run lint
npm test                 # integration tests against dms_test (real Postgres; run db:migrate:test first)
```

## How it works (short)

- **Every document** is draft → submitted (posts to the ledgers) → cancelled (adds reverse rows). Ledger rows are never edited or deleted.
- **Stock ledger:** one row per item × warehouse × batch movement. Each row stores the running qty and average cost after it posts. `stock_balances` is a cache updated in the same transaction.
- **Party ledger:** signed open items for receivables and payables. What is still owed on an invoice = SUM of its rows. Receipts settle the oldest due bill first, and any extra stays on the account as an advance.
- **Progress counters** (`received_qty`, `invoiced_qty`, `billed_qty`, `returned_qty`) are always recomputed with SUM in the same transaction, never incremented.
- **Credit control:** a sales order is blocked when the shop is over its credit limit (what it owes + undelivered orders), or when it has any overdue bill.
- **Qty** is stored in pieces. The UI takes cartons + pieces, using `items.pcs_per_carton`.

## Not in v1

Login/roles, the salesman mobile app, route/beat planning, delivery trips with cash settlement, trade schemes, full general ledger and tax (FBR), Urdu UI.
