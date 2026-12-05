// Real business workflows against the Auth, Firestore, Functions and Storage emulators,
// using the same client SDK and security rules as the browser.
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { applyActionCode, connectAuthEmulator, createUserWithEmailAndPassword, getAuth, sendEmailVerification, signInWithEmailAndPassword, signOut, confirmPasswordReset, sendPasswordResetEmail } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { connectStorageEmulator, getStorage, ref, uploadBytes } from 'firebase/storage';
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays, pkDate } from '../shared/domain';

const PROJECT = 'demo-shop-erp';
const PASSWORD = 'Emulator-only-123';
let n = 0;
function client(name: string) {
  const app: FirebaseApp = initializeApp({ apiKey: 'demo-key', projectId: PROJECT, authDomain: `${PROJECT}.firebaseapp.com`, storageBucket: `${PROJECT}.appspot.com`, appId: 'demo' }, name);
  const auth = getAuth(app), db = getFirestore(app), fns = getFunctions(app, 'asia-south1'), storage = getStorage(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  const call = async <T = any>(action: string, data: object = {}, requestId = `req-${Date.now()}-${++n}`) => (await httpsCallable(fns, 'erp')({ action, data, requestId })).data as T;
  const session = async (data: object = {}) => {
    const r = (await httpsCallable(fns, 'session')(data)).data as any;
    await auth.currentUser!.getIdToken(true);
    return r;
  };
  const rows = async (col: string, ...w: [string, any][]) => (await getDocs(query(collection(db, col), ...w.map(([f, v]) => where(f, '==', v))))).docs.map((d) => ({ id: d.id, ...d.data() }) as any);
  const one = async (path: string) => (await getDoc(doc(db, path))).data() as any;
  return { auth, db, storage, call, session, rows, one, fns };
}
const oob = async (email: string, type: string) => {
  const body = (await (await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/oobCodes`)).json()) as any;
  return body.oobCodes.filter((c: any) => c.email === email && c.requestType === type).at(-1).oobCode as string;
};
const denied = (p: Promise<unknown>) => expect(p).rejects.toThrow(/permission|insufficient|unauthorized|false for|evaluation error/i);

const admin = client('admin'), cashier = client('cashier'), tailor = client('tailor'), customer = client('customer'), other = client('other');
const ids: Record<string, string> = {};
const today = pkDate();

beforeAll(async () => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
});

describe('ERP workflows', () => {
  it('owner becomes admin only after verifying the email', async () => {
    const email = 'muhammadumera104@gmail.com';
    await createUserWithEmailAndPassword(admin.auth, email, PASSWORD);
    expect((await admin.session()).status).toBe('verify_email');
    await sendEmailVerification(admin.auth.currentUser!);
    await applyActionCode(admin.auth, await oob(email, 'VERIFY_EMAIL'));
    await admin.auth.currentUser!.reload();
    await admin.auth.currentUser!.getIdToken(true);
    expect(await admin.session()).toMatchObject({ status: 'ready', role: 'admin' });
    expect((await admin.rows('accounts')).length).toBe(4);
  });

  it('creates a product with stock and a unique barcode', async () => {
    const p = await admin.call('saveProduct', { name: 'Lawn 3-Piece', designNumber: 'D-101', category: "Women's Suits", variants: [{ color: 'Blue', size: 'M', purchasePrice: 1000, sellingPrice: 2000, minStock: 2, openingQty: 10 }] });
    ids.product = p.id;
    const [v] = await admin.rows('product_variants', ['productId', p.id]);
    ids.variant = v.id;
    expect(v.qty).toBe(10);
    expect(v.barcode).toBeTruthy();
    await expect(admin.call('saveProduct', { name: 'Dup', designNumber: 'd-101', category: 'Kurta', variants: [] })).rejects.toThrow(/already exists/);
  });

  it('creates staff logins through a password-reset link', async () => {
    for (const [c, email, role, name] of [[cashier, 'cashier@example.test', 'cashier', 'Ali'], [tailor, 'tailor@example.test', 'tailor', 'Bilal']] as const) {
      const emp = await admin.call('saveEmployee', { name, phone: '0300', jobTitle: role, joiningDate: today, salary: 30000, salaryType: 'monthly' });
      await admin.call('createStaffUser', { employeeId: emp.id, email, role });
      await sendPasswordResetEmail(c.auth, email);
      await confirmPasswordReset(c.auth, await oob(email, 'PASSWORD_RESET'), PASSWORD);
      await signInWithEmailAndPassword(c.auth, email, PASSWORD);
      expect((await c.session()).role).toBe(role);
      ids[role] = emp.id;
    }
  });

  it('customers self-register and cannot escalate', async () => {
    for (const [c, email] of [[customer, 'sara@example.test'], [other, 'other@example.test']] as const) {
      await createUserWithEmailAndPassword(c.auth, email, PASSWORD);
      expect((await c.session({ name: email.split('@')[0], phone: '0301', role: 'admin' })).role).toBe('customer');
    }
    ids.customer = customer.auth.currentUser!.uid;
    await expect(customer.call('createSale', { items: [] })).rejects.toThrow(/permission/);
    await denied(setDoc(doc(customer.db, `users/${ids.customer}`), { role: 'admin', active: true }));
    await denied(updateDoc(doc(cashier.db, `product_variants/${ids.variant}`), { qty: 999 }));
  });

  it('sells with partial payment: stock, balance, ledger and cash all move once', async () => {
    const data = { customerId: ids.customer, items: [{ variantId: ids.variant, qty: 3 }], payments: [{ method: 'cash', amount: 4000 }] };
    const first = await cashier.call('createSale', data, 'idempotent-sale-1');
    const again = await cashier.call('createSale', data, 'idempotent-sale-1');
    expect(again.invoiceNo).toBe(first.invoiceNo);
    ids.sale = first.id;
    expect(first).toMatchObject({ total: 6000, paid: 4000, balance: 2000 });
    expect((await admin.one(`product_variants/${ids.variant}`)).qty).toBe(7);
    expect((await admin.one(`customers/${ids.customer}`)).balance).toBe(2000);
    expect((await admin.one('accounts/cash')).balance).toBe(4000);
    expect((await admin.rows('sales')).length).toBe(1);
  });

  it('rejects overselling, unpaid walk-ins and excessive discounts', async () => {
    await expect(cashier.call('createSale', { items: [{ variantId: ids.variant, qty: 50 }], payments: [] })).rejects.toThrow(/Not enough stock/);
    await expect(cashier.call('createSale', { items: [{ variantId: ids.variant, qty: 1 }] })).rejects.toThrow(/Walk-in/);
    await expect(cashier.call('createSale', { items: [{ variantId: ids.variant, qty: 1 }], discount: 900, payments: [{ amount: 1100 }] })).rejects.toThrow(/manager or admin/);
  });

  it('receives the remaining payment', async () => {
    await cashier.call('receivePayment', { customerId: ids.customer, saleId: ids.sale, amount: 2000, method: 'jazzcash' });
    expect((await admin.one(`sales/${ids.sale}`))).toMatchObject({ balance: 0, status: 'paid' });
    expect((await admin.one(`customers/${ids.customer}`)).balance).toBe(0);
    expect((await admin.one('accounts/jazzcash')).balance).toBe(2000);
  });

  it('good returns restock and refund; damaged returns do not restock', async () => {
    const good = await cashier.call('createReturn', { saleId: ids.sale, items: [{ variantId: ids.variant, qty: 1, condition: 'good' }], reason: 'size', settlement: 'refund' });
    expect(good.refunded).toBe(2000);
    expect((await admin.one(`product_variants/${ids.variant}`)).qty).toBe(8);
    await cashier.call('createReturn', { saleId: ids.sale, items: [{ variantId: ids.variant, qty: 1, condition: 'damaged' }], reason: 'torn', settlement: 'credit' });
    const v = await admin.one(`product_variants/${ids.variant}`);
    expect(v).toMatchObject({ qty: 8, damagedQty: 1 });
    expect((await admin.one(`customers/${ids.customer}`))).toMatchObject({ storeCredit: 2000, balance: 0 });
    expect((await admin.one('accounts/cash')).balance).toBe(2000);
  });

  it('exchanges an item', async () => {
    const r = await cashier.call('createReturn', { saleId: ids.sale, items: [{ variantId: ids.variant, qty: 1, condition: 'good' }], reason: 'colour', exchange: { items: [{ variantId: ids.variant, qty: 1 }] } });
    expect(r).toMatchObject({ refunded: 0, exchange: { total: 2000, balance: 0 } });
    expect((await admin.one(`product_variants/${ids.variant}`)).qty).toBe(8);
    expect((await admin.one(`customers/${ids.customer}`)).balance).toBe(0);
  });

  it('purchases raise stock, average cost and supplier payable', async () => {
    const supplier = await admin.call('saveSupplier', { name: 'Faisalabad Textiles' });
    await admin.call('createPurchase', { supplierId: supplier.id, purchaseDate: today, items: [{ variantId: ids.variant, qty: 8, unitCost: 1200 }], paid: 1000 });
    expect((await admin.one(`product_variants/${ids.variant}`)).qty).toBe(16);
    expect((await admin.one(`variant_costs/${ids.variant}`)).cost).toBe(1100);
    expect((await admin.one(`suppliers/${supplier.id}`)).balance).toBe(8600);
    await admin.call('paySupplier', { supplierId: supplier.id, amount: 600 });
    expect((await admin.one(`suppliers/${supplier.id}`)).balance).toBe(8000);
  });

  it('runs an alteration from assignment to delivery', async () => {
    const a = await cashier.call('saveAlteration', { customerId: ids.customer, customerName: 'sara', phone: '0301', alterationType: 'Fitting', workerId: ids.tailor, charges: 500, receivedDate: today, expectedDate: addDays(today, 3) });
    expect((await tailor.rows('alterations', ['assignedUid', tailor.auth.currentUser!.uid])).length).toBe(1);
    await tailor.call('setAlterationStatus', { id: a.id, status: 'In Progress' });
    await tailor.call('setAlterationStatus', { id: a.id, status: 'Completed' });
    await expect(tailor.call('setAlterationStatus', { id: a.id, status: 'Delivered' })).rejects.toThrow(/Tailors/);
    await cashier.call('alterationPayment', { id: a.id, amount: 500 });
    await cashier.call('setAlterationStatus', { id: a.id, status: 'Delivered' });
    expect((await admin.one(`customers/${ids.customer}`)).balance).toBe(0);
  });

  it('records and reverses an expense', async () => {
    const before = (await admin.one('accounts/cash')).balance;
    const e = await admin.call('addExpense', { name: 'Electricity bill', category: 'Electricity', amount: 700, date: today });
    expect((await admin.one('accounts/cash')).balance).toBe(before - 700);
    await admin.call('reverseExpense', { id: e.id, reason: 'duplicate' });
    expect((await admin.one('accounts/cash')).balance).toBe(before);
  });

  it('detects lateness, applies only approved deductions, pays salary once', async () => {
    const day = addDays(today, -1);
    await admin.call('markAttendance', { employeeId: ids.cashier, date: day, status: 'present', checkIn: '09:25', reason: 'register' });
    const key = `${ids.cashier}_${day}`;
    expect((await admin.one(`attendance/${key}`))).toMatchObject({ status: 'late', lateMinutes: 15, deductionStatus: 'pending' });
    await admin.call('decideDeduction', { id: key, approve: true, amount: 150, reason: 'policy' });
    await admin.call('addAdvance', { employeeId: ids.cashier, amount: 5000 });
    await admin.call('addAdjustment', { employeeId: ids.cashier, month: day.slice(0, 7), type: 'bonus', amount: 1000, reason: 'Eid' });
    const period = { employeeId: ids.cashier, from: day.slice(0, 8) + '01', to: day.slice(0, 8) + '28' };
    if (day > period.to) period.to = day;
    const p = await admin.call('generatePayroll', period);
    await expect(admin.call('generatePayroll', period)).rejects.toThrow(/already exists/);
    expect(await admin.one(`payroll/${p.id}`)).toMatchObject({ basic: 30000, bonus: 1000, lateDeduction: 150, advanceRecovery: 5000, net: 25850, status: 'draft' });
    await expect(admin.call('paySalary', { id: p.id, amount: 100 })).rejects.toThrow(/Approve/);
    await admin.call('approvePayroll', { id: p.id });
    await admin.call('paySalary', { id: p.id, amount: 10000 });
    await admin.call('paySalary', { id: p.id, amount: 15850, method: 'bank' });
    expect((await admin.one(`payroll/${p.id}`)).status).toBe('paid');
    ids.payroll = p.id;
  });

  it('self check-in works once per day', async () => {
    await cashier.call('checkIn');
    await expect(cashier.call('checkIn')).rejects.toThrow(/Already/);
    await cashier.call('checkOut');
  });

  it('keeps each customer and employee inside their own records', async () => {
    const uid = customer.auth.currentUser!.uid;
    expect((await customer.rows('sales', ['customerUid', uid])).length).toBe(2);
    await denied(other.rows('sales', ['customerUid', uid]));
    await denied(other.one(`sales/${ids.sale}`));
    await denied(other.one(`customers/${uid}`));
    await denied(customer.rows('product_variants'));
    await denied(customer.one(`sale_costs/${ids.sale}`));
    await denied(tailor.one(`payroll/${ids.payroll}`));
    await denied(tailor.one(`compensation/${ids.cashier}`));
    expect((await cashier.one(`payroll/${ids.payroll}`)).net).toBe(25850);
    await denied(cashier.rows('financial_transactions'));
    await denied(cashier.one(`variant_costs/${ids.variant}`));
    await expect(cashier.call('approvePayroll', { id: ids.payroll })).rejects.toThrow(/permission/);
  });

  it('protects storage', async () => {
    const png = new Uint8Array([137, 80, 78, 71]);
    await uploadBytes(ref(admin.storage, 'products/a.png'), png, { contentType: 'image/png' });
    await denied(uploadBytes(ref(customer.storage, 'products/b.png'), png, { contentType: 'image/png' }));
  });

  it('manages cash, keeps books consistent and exports a backup', async () => {
    await admin.call('cashMovement', { type: 'owner_investment', accountId: 'cash', amount: 50000, description: 'Capital' });
    await admin.call('transfer', { from: 'cash', to: 'bank', amount: 10000 });
    const accounts = await admin.rows('accounts'), txs = await admin.rows('financial_transactions');
    for (const a of accounts) expect(txs.filter((t) => t.accountId === a.id).reduce((s, t) => s + t.amount, 0)).toBe(a.balance);
    const backup = await admin.call('exportBackup');
    expect(backup.documents).toBeGreaterThan(30);
  });

  it('data persists across logout/login and deactivation blocks access', async () => {
    await signOut(cashier.auth);
    await signInWithEmailAndPassword(cashier.auth, 'cashier@example.test', PASSWORD);
    expect((await cashier.rows('sales')).length).toBe(2);
    await admin.call('setUserActive', { uid: cashier.auth.currentUser!.uid, active: false });
    await denied(cashier.rows('product_variants'));
    await expect(cashier.call('createSale', { items: [{ variantId: ids.variant, qty: 1 }] })).rejects.toThrow(/not active|permission|authenticat/i);
  });

  it('locks out whoever pre-registered an email before it was given a login', async () => {
    const squatter = client('squatter');
    const emp = await admin.call('saveEmployee', { name: 'New Hire', phone: '0300', jobTitle: 'cashier', joiningDate: today, salary: 30000, salaryType: 'monthly' });
    const cust = await admin.call('saveCustomer', { name: 'Walk In', phone: '0302' });
    for (const [email, grant] of [
      ['hire@example.test', () => admin.call('createStaffUser', { employeeId: emp.id, email: 'hire@example.test', role: 'cashier' })],
      ['walkin@example.test', () => admin.call('inviteCustomer', { customerId: cust.id, email: 'walkin@example.test' })],
    ] as const) {
      await createUserWithEmailAndPassword(squatter.auth, email, PASSWORD);
      await signOut(squatter.auth);
      await grant();
      await expect(signInWithEmailAndPassword(squatter.auth, email, PASSWORD)).rejects.toThrow(/wrong-password|invalid-credential/);
    }
  });

  it('saves a product with only a name and price', async () => {
    const a = await admin.call('saveProduct', { name: 'Ramsha', variants: [{ sellingPrice: 2500, purchasePrice: '' }] });
    await admin.call('saveProduct', { name: 'Ramsha Two', variants: [{ sellingPrice: 2600, purchasePrice: '' }] });
    expect((await admin.one(`products/${a.id}`)).designNumber).toBe(a.code);
  });

  it('lets the owner record old khata history that only that customer can read', async () => {
    const uid = customer.auth.currentUser!.uid;
    const before = await admin.one(`customers/${uid}`);
    const cash = (await admin.one('accounts/cash')).balance;
    await admin.call('addKhataEntry', { customerId: uid, type: 'purchase', date: '2026-01-15', amount: 5000, description: 'Old bill' });
    await admin.call('addKhataEntry', { customerId: uid, type: 'payment', date: '2026-02-01', amount: 2000, description: 'Old payment' });
    expect((await customer.one(`customers/${uid}`)).balance).toBe(before.balance + 3000);
    expect((await admin.one('accounts/cash')).balance).toBe(cash);
    const khata = await customer.rows('ledger_entries', ['partyUid', uid]);
    expect(khata.find((e) => e.description === 'Old bill').date).toBe('2026-01-15');
    await denied(other.rows('ledger_entries', ['partyUid', uid]));
    await expect(customer.call('addKhataEntry', { customerId: uid, type: 'payment', date: today, amount: 1, description: 'x' })).rejects.toThrow(/permission/);
  });
});

describe('Vercel server adapter', () => {
  const invoke = async (headers: Record<string, string>, body?: object, method = 'POST') => {
    // @ts-expect-error generated bundle without types
    const { default: handler } = await import('../api/rpc.js');
    let status = 0, json: any;
    const res = { setHeader() {}, status(s: number) { status = s; return this; }, json(b: unknown) { json = b; } };
    await handler({ method, headers, body }, res);
    return { status, json };
  };
  const bearer = async (c: typeof admin) => ({ authorization: `Bearer ${await c.auth.currentUser!.getIdToken(true)}` });

  it('rejects calls without a valid token', async () => {
    expect((await invoke({}, { name: 'erp', data: {} })).status).toBe(401);
    expect((await invoke({ authorization: 'Bearer forged' }, { name: 'session', data: {} })).status).toBe(401);
    expect((await invoke({}, undefined, 'GET')).status).toBe(401);
  });
  it('signs uploads only for permitted roles and never returns the secret', async () => {
    const body = { name: 'uploadSignature', data: { folder: 'products' } };
    expect((await invoke(await bearer(customer), body)).status).toBe(403);
    expect((await invoke(await bearer(admin), body)).status).toBe(412);
    Object.assign(process.env, { CLOUDINARY_CLOUD_NAME: 'test-cloud', CLOUDINARY_API_KEY: 'test-key', CLOUDINARY_API_SECRET: 'test-secret' });
    const ok = await invoke(await bearer(admin), body);
    expect(ok.status).toBe(200);
    expect(ok.json.result.fields.signature).toMatch(/^[0-9a-f]{40}$/);
    expect(JSON.stringify(ok.json)).not.toContain('test-secret');
    expect((await invoke(await bearer(admin), { name: 'uploadSignature', data: { folder: '../other' } })).status).toBe(400);
  });
  it('enforces roles and runs actions for signed-in users', async () => {
    const data = { action: 'saveSupplier', data: { name: 'Adapter Supplier' }, requestId: 'adapter-supplier-1' };
    expect((await invoke(await bearer(customer), { name: 'erp', data })).status).toBe(403);
    const ok = await invoke(await bearer(admin), { name: 'erp', data });
    expect(ok.status).toBe(200);
    expect(ok.json.result).toBeTruthy();
    expect((await invoke(await bearer(admin), { name: 'session', data: {} })).json.result.role).toBe('admin');
  });
});

describe('separate websites', () => {
  const ownerB = client('ownerB');
  const OWNER_B = 'mobile.owner@example.test';
  const inSite = async <T = any>(c: ReturnType<typeof client>, action: string, data: object = {}, site = 'ali-mobiles') =>
    (await httpsCallable(c.fns, 'erp')({ action, data, site, requestId: `site-${Date.now()}-${++n}` })).data as T;
  const sessionIn = async (c: ReturnType<typeof client>, site = 'ali-mobiles') => (await httpsCallable(c.fns, 'session')({ site })).data as any;
  const all = async (c: ReturnType<typeof client>, path: string) => (await getDocs(collection(c.db, path))).docs.map((d) => d.data() as any);
  const details = { slug: 'ali-mobiles', template: 'mobile', shopName: 'Ali Mobiles', ownerName: 'Ali Raza', ownerEmail: OWNER_B, phone: '0300', address: 'Lahore', tagline: '' };

  it('only the platform owner can create a website, once per address', async () => {
    await expect(other.call('createSite', details)).rejects.toThrow(/platform owner/);
    await admin.call('createSite', details);
    await expect(admin.call('createSite', details)).rejects.toThrow(/already taken/);
    expect((await getDoc(doc(other.db, 'sites/ali-mobiles'))).data()).toMatchObject({ shopName: 'Ali Mobiles', template: 'mobile' });
    expect((await getDoc(doc(other.db, 'sites/ali-mobiles'))).data()).not.toHaveProperty('ownerEmail');
    await denied(getDoc(doc(other.db, 'site_owners/ali-mobiles')));
    await denied(getDocs(collection(other.db, 'sites')));
  });

  it('the new owner is admin of that website only', async () => {
    await sendPasswordResetEmail(ownerB.auth, OWNER_B);
    await confirmPasswordReset(ownerB.auth, await oob(OWNER_B, 'PASSWORD_RESET'), PASSWORD);
    await signInWithEmailAndPassword(ownerB.auth, OWNER_B, PASSWORD);
    expect(await sessionIn(ownerB)).toMatchObject({ status: 'ready', role: 'admin' });
    const settings = (await getDoc(doc(ownerB.db, 'tenants/ali-mobiles/settings/business'))).data()!;
    expect(settings.categories).toContain('Smartphones');
    expect(await all(ownerB, 'tenants/ali-mobiles/accounts')).toHaveLength(4);
    await denied(all(ownerB, 'customers'));
    await denied(all(ownerB, 'products'));
    await expect(inSite(ownerB, 'createSite', { ...details, slug: 'second' })).rejects.toThrow(/platform owner/);
    await expect(ownerB.call('saveCustomer', { name: 'x' })).rejects.toThrow(/not active|permission/i);
  });

  it('keeps records apart in both directions', async () => {
    const rootProducts = (await admin.rows('products')).length;
    await inSite(ownerB, 'saveProduct', { name: 'Galaxy A15', variants: [{ color: 'Black', size: '128GB', sellingPrice: 45000, openingQty: 3, purchasePrice: 40000 }] });
    expect(await all(ownerB, 'tenants/ali-mobiles/products')).toHaveLength(1);
    expect(await admin.rows('products')).toHaveLength(rootProducts);
    await denied(all(cashier, 'tenants/ali-mobiles/products'));
    await denied(all(admin, 'tenants/ali-mobiles/products'));
    await expect(inSite(admin, 'saveProduct', { name: 'Intruder', variants: [] })).rejects.toThrow(/not active/);
    await denied(setDoc(doc(ownerB.db, 'tenants/ali-mobiles/products/direct'), { name: 'x' }));
  });

  it('a website owner cannot disturb logins of another business', async () => {
    const email = 'muhammadumera104@gmail.com';
    const c = await inSite(ownerB, 'saveCustomer', { name: 'Platform owner as buyer', phone: '0300' });
    await inSite(ownerB, 'inviteCustomer', { customerId: c.id, email });
    await inSite(ownerB, 'setUserActive', { uid: admin.auth.currentUser!.uid, active: false });
    await signOut(admin.auth);
    await signInWithEmailAndPassword(admin.auth, email, PASSWORD);
    expect((await admin.session()).role).toBe('admin');
  });

  it('a switched-off website is closed to everyone in it', async () => {
    await admin.call('setSiteActive', { slug: 'ali-mobiles', active: false });
    await expect(inSite(ownerB, 'saveCustomer', { name: 'Late', phone: '1' })).rejects.toThrow(/switched off/);
    await denied(all(ownerB, 'tenants/ali-mobiles/products'));
    await expect(inSite(ownerB, 'saveCustomer', { name: 'x' }, 'no-such-shop')).rejects.toThrow(/does not exist/);
  });
});
