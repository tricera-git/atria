# Atriva — Gated B2B Commerce Platform

Multi-tenant, approval-based B2B eCommerce platform (working name Gatehouse).
First tenant: **FYF Medical**. Built per the FYF Gated Commerce Build Codex;
the platform itself is tenant-neutral (a future "Bill's Marine Supply" runs
fully isolated on the same deployment).

**Status: all codex phases (A–I) complete**, in the Atriva design language:
onboarding applications with a drag-and-drop form builder, catalog with lots &
COAs, tier/negotiated/quantity/promo pricing, checkout with store credit +
loyalty redemption, fulfillment (shipments, cancellations, returns/RMA,
refunds), loyalty with accelerators and a reward catalog, quotes and sales-rep
attribution with commissions & payout batches, automations (trigger →
conditions → actions), REST API v1 + webhooks, external inventory sync,
purchasing (vendors, POs, receiving), an 8-report suite with CSV export, a
dedicated sales-rep portal at `/sales`, and permission-aware navigation for
every role. 109 vitest tests.

## Stack

- Next.js 16 (App Router, server actions) + React 19 + TypeScript + Tailwind 4
- PostgreSQL via Prisma 7 (driver adapter `@prisma/adapter-pg`)
- Sessions: opaque tokens (SHA-256 hashed at rest), httpOnly cookies, argon2id passwords, magic links
- Vitest for tests

## Architecture

### Identity model (codex §2.2)

```
Global User (unique email, one login)
  ├── PlatformMembership        → operates the SaaS (/platform)
  ├── TenantStaffMembership(s)  → staff role per tenant (/admin)
  └── CustomerMembership(s)     → Phase B
```

One person = one `User` row, reusable across tenants. Staff creation reuses an
existing identity when the email is already registered.

### Tenant resolution

Tenant context derives from the request **host**, never from client input:

- `<slug>.localhost:3000` → slug lookup (development)
- any other hostname → `tenant_domains` table (custom domains, e.g. `order.fyfmedical.com`)
- bare `localhost` → no tenant (platform admin context)

`getActiveTenant()` (src/server/tenant-context.ts) memoizes this per request.

### Authorization (codex §2.3)

Every server action/page re-validates from the DB via guards in
`src/server/context.ts`:

- `requireUser()` — session cookie → user
- `requirePlatformAdmin()` — platform membership; fully separate from tenant staff
- `requireTenantStaff(permission?)` — host tenant → active membership → effective
  permission check

Effective permissions = role permissions + per-user grants − per-user revokes
(`src/lib/permissions.ts`). Roles are per-tenant templates (Super Admin,
Operations, Sales, Accounting) seeded on tenant creation; tenant admins can edit
roles, create new ones, and override individual staff.

### Sessions (codex §7)

One active session per user: login (password or magic link) revokes all other
sessions and emails the user (dev: logged to stdout). Tokens are 256-bit random,
stored only as SHA-256 hashes. Magic links are single-use (atomic claim) and
expire in 15 minutes.

### Audit (codex §62)

`audit()` (src/server/audit.ts) writes append-only rows, accepts a transaction
client so audit entries commit atomically with their mutation. Platform-level
events have `tenantId = null`; the tenant admin audit view is strictly
tenant-scoped.

## Development

```bash
# Postgres (Docker) — first time on a machine:
docker run -d --name fyf-pg -p 5435:5432 \
  -e POSTGRES_PASSWORD=fyf_dev_pw -e POSTGRES_DB=fyf_dev postgres:16
docker exec fyf-pg psql -U postgres -c "CREATE DATABASE fyf_shadow;"  # for prisma migrate diff
# thereafter just: docker start fyf-pg

cp .env.example .env         # DATABASE_URL etc.
npm install                  # postinstall runs prisma generate
npx prisma migrate deploy    # apply all migrations
npm run seed                 # idempotent dev seed
npm run dev
npm run worker               # optional second terminal: webhooks, scheduled jobs, heartbeat
```

- Platform admin: http://localhost:3000/platform — `cfisk@tricera.io`
- Tenant admin: http://fyf-medical.localhost:3000/admin — `admin@fyfmedical.com`
  (also seeded: ops@, sarah@, accounting@fyfmedical.com)
- Customer portal: http://fyf-medical.localhost:3000/portal —
  `dan@pureaesthetics.example` (Owner), `kerry@pureaesthetics.example` (Purchaser)
- Public application form: http://fyf-medical.localhost:3000/apply
  (a pending "Revive Med Spa" application is seeded for review demos)
- All dev passwords: `Welcome1234!!` — the login page also has one-click dev sign-in

```bash
npm test            # vitest: permission resolution, host parsing, tenant isolation
npm run typecheck
```

## Repository layout

```
prisma/
  schema.prisma        # Phase A entities; migrations under prisma/migrations
  seed.ts
src/
  lib/                 # pure helpers: permissions registry, host parsing, crypto, prisma client
  server/              # business logic (testable, UI-free)
    auth/              # password, session, login/magic-link
    context.ts         # authorization guards
    tenant-context.ts  # host → tenant resolution
    tenants.ts staff.ts audit.ts mail.ts
  app/
    login/ auth/magic/ # authentication UI + routes
    platform/          # platform admin (dashboard, tenants, audit)
    admin/             # tenant admin (dashboard, staff, roles, settings, audit)
tests/                 # vitest suites
```

## Conventions

- Schema changes only via `prisma migrate dev --name ...` — never edit applied migrations.
- All mutations go through `src/server/*` services: tenant-scoped lookups,
  transactions, audit entries. UI never encodes authorization.
- Money (later phases): `Decimal`; timestamps: `timestamptz` (Prisma `DateTime`).
- No PHI in Phase 1 (codex §2.4). No raw card data ever (Accept.Blue tokens, Phase E).

## Phase B notes

- Customer permission registry: `src/lib/customer-permissions.ts` (role
  templates + per-membership grant/revoke overrides, like the staff side).
- Active-organization selector: cookie `fyf_active_org`, re-validated against
  memberships on every request (`src/server/customer-context.ts`).
- Application approval uses optimistic concurrency — a second approver gets
  "already approved by [name]" (codex §9.2). Approval maps well-known field
  keys onto the org record and grants the applicant Owner/Admin.
- Invitations are single-use, email-bound, 7-day expiring tokens. Invited orgs
  are ACTIVE but `onboardingComplete=false` until required data is filled in.

## Phase C notes

- Search (`src/server/search.ts`) is the abstraction boundary — Postgres
  pg_trgm + a `catalog_norm()` SQL function today (BPC157 ≡ BPC-157 ≡ "bpc
  157"), swappable for Meilisearch/Typesense later. Weights per codex §19;
  relevance ties sort by price descending. Typeahead: `GET /api/search`
  (auth + active-org scoped) + debounced client search box.
- Eligibility (`src/server/catalog-eligibility.ts`): HIDDEN/DISCONTINUED never
  render; per-org deny restrictions apply at SKU and family level (§15).
- Bundles are sellable SKUs (`isBundle`) with `BundleComponent` rows —
  component inventory deduction lands with checkout in Phase E (§16).
- Lots (§18) hang off SKUs with COAs as `ProductDocument(isCoa)` rows tied to
  the lot. Documents are URL-based until object storage arrives.
- `quantityOnHand` on SKUs is display-only cached availability; the full
  native/external inventory engine is Phase E.

## Phase D notes

- Pipeline (`src/server/pricing.ts`, §20): `computePricing()` is pure —
  `loadPricingContext()` does all I/O. Stage 1 negotiated → tier → standard;
  Stage 2 quantity rules (SAME_SKU / SELECTED_SKUS / FAMILY /
  SELECTED_FAMILIES; best single rule per line); Stage 3 promotions —
  stackables apply cumulatively after the quantity discount, each
  non-stackable is evaluated alone on the Stage-1 base and the cheapest final
  unit price wins. Free-shipping benefits are tracked separately.
- Output is snapshot-ready per §20.5 (standard/tier/negotiated, base source,
  rule + promo ids and amounts, final unit price) — order lines persist it in
  Phase E, and checkout always reprices.
- Scheduled/bulk changes apply lazily when pricing screens load (plus an
  "Apply due now" button); a background worker takes over in Phase H.
- Tier qualification is spend-based config on the tier; automatic movement
  activates in Phase E when orders provide spend. Manual override mode
  preserves assignments meanwhile (§21.1).
- All price mutations audit as `price.changed` with scope metadata (§20.7).

## Phase E notes

- Checkout (`src/server/checkout.ts`): revalidate → reprice → TX1 reserve
  inventory under `SELECT … FOR UPDATE` row locks (last unit cannot oversell;
  bundles reserve components) + create PENDING_PAYMENT order with §20.5
  snapshots → charge gateway outside the transaction → TX2 confirm (RECEIVED)
  or release + PAYMENT_FAILED. Order numbers come from an atomic per-tenant
  upsert counter.
- Payments (`src/server/payments/`): `PaymentGateway` interface; Accept.Blue
  adapter activates with `ACCEPT_BLUE_API_KEY`/`ACCEPT_BLUE_PIN`, otherwise a
  deterministic dev stub (labels containing "fail" decline). Only vault ids +
  display metadata are stored — never PAN.
- Tier automation (`src/server/tier-qualification.ts`) recalculates after
  every paid order; manual-override orgs are skipped (§21.1).
- Invoices are generated with pdf-lib at
  `/portal/orders/[id]/invoice` (org-scoped).
- Customer order statuses: Received → Shipped → Delivered (§26); payment
  sub-states stay internal. Staff transitions live on `/admin/orders`.

## Phase F notes

- Store credit (`src/server/store-credit.ts`) is a ledger with `balanceAfter`,
  written under a customer-organization row lock — concurrent checkouts cannot
  double-spend (§25). Checkout applies credit before charging; fully-covered
  orders skip the gateway; failed payments reverse the applied credit.
- Shipments (`src/server/fulfillment.ts`): per-item quantities with over-ship
  guards; order → SHIPPED when fully shipped, → DELIVERED when all shipments
  deliver. Lot assignment validates family/variant scope and decrements lot
  quantity; the customer's order shows the fulfilled lot's COA and says
  "not available" honestly when the lot has none (§18.1).
- Cancellations (§57) never auto-refund: staff decline or complete with a
  refund or store credit; completing restocks unshipped inventory (bundles
  restock components).
- Returns (§56): approve assigns a sequential RMA number; completing refunds
  the snapshot value via `gateway.refund()` or grants store credit, with
  optional restock. Refunds can never exceed the captured amount.

## Phase G notes

- Loyalty (`src/server/loyalty.ts`, §35): EARN rows carry `remaining` + a
  per-event 12-month expiry; redemptions consume FIFO under the same
  customer-org row lock as store credit and record their consumption, so
  payment failures restore exactly. Redemption applies before store credit at
  checkout (§71 order); fully consistent reversal on refunds. Accelerators
  (SKU/family, optional window) multiply earn per line; expiry runs from the
  loyalty admin screen until the Phase H worker. No manual point adjustments.
- Quotes (§30, `src/server/quotes.ts`): staff/rep builds a preloaded cart,
  Owner/Admin + Purchaser users are emailed a review link, and acceptance
  loads the ACTIVE cart at current prices.
- Rep orders (§31–33): `placeOrder({repUserId})` records the rep as actor and
  attribution target; customer-originated orders attribute to the assigned
  rep. MANUAL approval mode blocks direct rep placement (send a quote
  instead). The `/admin/sales` console scopes to assigned accounts (§32).
- Tax exemption (§34): APPROVED + unexpired certificates only
  (`isTaxExempt()`); review from the customer page.
- Complementary recommendations (§36) are family→family links honoring
  eligibility and stock; customer health (§42) aggregates on demand.

## Next phases

Phase H: automation engine (trigger→conditions→actions, once-on-crossing
thresholds, gated mutating actions), REST API + keys, webhooks with
retry/replay, external inventory sync, email domain config. Then reporting
polish (I).
