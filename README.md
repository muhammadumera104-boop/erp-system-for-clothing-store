# Clothing Shop ERP

ERP for a Pakistani clothing shop: POS, stock, customers, purchases, alterations, returns, expenses, attendance, payroll, accounts, reports, and three portals (Owner, Employee, Customer). React + TypeScript front end, Firebase back end. PKR, Pakistan time, English and (partial) Urdu.

**Current state:** built and tested against the local Firebase emulators. **Not deployed.** The live project `shop-erp-system` still needs the console steps below.

## Run locally (no production data touched)

```powershell
npm install
```
```powershell
npm --prefix functions install
```
```powershell
npm run emulators
```
In a second terminal, add demo data:
```powershell
node scripts/seed-emulator.mjs
```
In a third:
```powershell
npm run dev:emu
```
Open http://localhost:5173. Test logins (emulator only) are listed at the top of `scripts/seed-emulator.mjs`. The emulators need Java 21+; `scripts/emulators.mjs` uses a portable copy in `.tools/` if present.

## Checks

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests for money, late and payroll rules |
| `npm run test:emu` | Workflow and security-rule tests on emulators (stop `npm run emulators` first) |
| `npm run build` | Production web build into `dist/` |

## Going live

Do these in order. Steps 1–5 are in the [Firebase console](https://console.firebase.google.com/project/shop-erp-system).

1. Upgrade to the **Blaze** plan (required for Cloud Functions and Storage). Set a budget alert.
2. **Authentication** → enable *Email/Password*.
3. **Firestore Database** → create in production mode, region `asia-south1`.
4. **Storage** → create the default bucket.
5. **Create the owner account first:** Authentication → Users → *Add user* with the owner email. Do this **before the site is public**, so nobody else can register that address. No password is stored in the code.
6. Sign in to the CLI and deploy:
   ```powershell
   npx firebase login
   ```
   ```powershell
   npm run build
   ```
   ```powershell
   npx firebase deploy --project shop-erp-system
   ```
7. Open the site → Owner portal → *Forgot password?* and set your password. Sign in, verify the email when asked, sign in again. The server then grants the admin role and creates the money accounts and default settings.
8. Settings → enter shop details, hours, tax and late policy. Accounts → enter opening balances.

The owner email defaults to the one in `functions/src/index.ts`; set `ADMIN_EMAIL` in `functions/.env` to change it.

### Hosting on Vercel instead

`vercel.json` is ready. Still deploy rules, indexes, storage rules and functions to Firebase, then add your Vercel domain under Authentication → Settings → Authorized domains.

### App Check (recommended)

Register a reCAPTCHA v3 key in Firebase App Check, set `VITE_APPCHECK_SITE_KEY` in `.env`, rebuild, confirm requests show as verified, then set `ENFORCE_APP_CHECK=true` in `functions/.env` and redeploy.

## How data is protected

- Browsers can only **read** what their role allows (`firestore.rules`). All business writes are denied to clients.
- Every change goes through the `erp` Cloud Function: role check, input validation, server-side price and money calculation, one transaction, duplicate-request protection, audit log.
- Cost prices and salaries live in separate collections that cashiers cannot read.
- Posted money records are not edited; they are reversed.

## Layout

| Path | Contents |
|---|---|
| `src/pages` | Screens |
| `src/three` | 3D landing scene |
| `shared/domain.ts` | Roles, permissions, calculations (used by both sides) |
| `functions/src` | Server actions |
| `firestore.rules`, `storage.rules` | Access rules |
| `tests` | Unit and emulator tests |

## Database (Firestore)

- **People:** `users`, `customers`, `suppliers`, `employees`, `compensation`
- **Stock:** `products`, `product_variants`, `variant_costs`, `inventory_movements`
- **Trade:** `sales`, `sale_costs`, `purchases`, `returns`, `payments`, `alterations`
- **Money:** `accounts`, `financial_transactions`, `ledger_entries`, `expenses`, `balances`, `cash_closings`, `daily_closings`
- **HR:** `attendance`, `leave_requests`, `payroll`, `salary_payments`, `salary_advances`, `salary_adjustments`
- **System:** `settings`, `notifications`, `audit_logs`, `footfall`

Sale and purchase line items are stored inside their parent document.

## Not built yet

- Multiple branches or warehouses and stock transfers
- Gift vouchers, discount campaigns, delivery tracking
- Supplier performance and period-to-period business comparison
- Automatic email or WhatsApp sending (buttons open a pre-filled WhatsApp message)
- Scheduled cloud database export (see `BACKUP.md`)
- Complete Urdu translation (menus and main labels only)

## Limits to know

Screens load whole collections, which is fine for a single shop's early volume. After tens of thousands of invoices, add date-bounded queries and pagination to control read cost.
