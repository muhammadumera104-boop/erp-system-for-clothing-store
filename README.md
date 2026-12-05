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

## Going live on free plans (current setup)

Firebase Spark (free) holds logins and data; the server code runs as a Vercel function (`server/vercel.ts`, bundled to `api/rpc.js`).

1. Firebase console: enable Email/Password sign-in, create Firestore (`asia-south1`), add the owner under Authentication > Users **before** the site is public.
2. `npx firebase deploy --only firestore --project shop-erp-system`
3. `npx vercel deploy --prod`
4. Firebase console > Project settings > Service accounts > *Generate new private key*. In Vercel > Project > Settings > Environment Variables add `FIREBASE_SERVICE_ACCOUNT` (the whole JSON file, marked Sensitive) and `CRON_SECRET` (any long random text). Delete the downloaded file afterwards. Never commit it. Redeploy.
5. Firebase console > Authentication > Settings > Authorized domains: add the Vercel domain.
6. Open the site > Owner portal, sign in, verify the email, sign in again.

Images and receipts go to Cloudinary: add `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` (Sensitive) in Vercel and redeploy. Uploaded file links are readable by anyone who has the link.

Limits of this setup: Firestore free quota is 50,000 reads and 20,000 writes a day; the daily closing runs once, some time after 00:30 Pakistan time; Vercel's Hobby plan is for non-commercial use, so a trading shop needs a paid Vercel plan or Firebase Blaze.

## Moving to Firebase Blaze later

Create the Storage bucket, run `npx firebase deploy --project shop-erp-system`, and point `call()` in `src/lib/api.ts` back to Cloud Functions.

## How data is protected

- Browsers can only **read** what their role allows (`firestore.rules`). All business writes are denied to clients.
- Every change goes through the `erp` server function: role check, input validation, server-side price and money calculation, one transaction, duplicate-request protection, audit log.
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

## Websites for other businesses

The platform owner opens **Websites** in the menu, chooses a template (clothing, mobile phone shop, water filter shop) and enters the business details. The new website lives at `/s/<name>`; its records are kept under `tenants/<name>/`, separate from the original shop and from each other. The owner sets a password from the emailed link and signs in on `/s/<name>/login/admin`.

Going live needs both the web app (Vercel) and `firestore.rules` deployed. All websites share one Firebase project, so they also share its free-plan limits.
