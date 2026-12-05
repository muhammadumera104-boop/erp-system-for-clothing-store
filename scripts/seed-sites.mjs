// Demo data for every feature, LOCAL EMULATORS ONLY (project demo-shop-erp). It cannot reach production.
// Usage: start the emulators, run `node scripts/seed-emulator.mjs`, then `node scripts/seed-sites.mjs`.
// Creates a mobile shop and a water filter shop, and completes the features the first script leaves empty.
// Test password for every demo login: Emulator-only-123
import { initializeApp } from 'firebase/app';
import { confirmPasswordReset, connectAuthEmulator, createUserWithEmailAndPassword, getAuth, sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { collection, connectFirestoreEmulator, getDocs, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

const PROJECT = 'demo-shop-erp', PASSWORD = 'Emulator-only-123', OWNER = 'muhammadumera104@gmail.com';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
const yesterday = new Date(Date.parse(today) - 86400_000).toISOString().slice(0, 10);
let n = 0;

function client(name, site = '') {
  const app = initializeApp({ apiKey: 'demo-key', projectId: PROJECT, appId: 'demo' }, `${name}-${++n}`);
  const auth = getAuth(app), fns = getFunctions(app, 'asia-south1'), db = getFirestore(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  const where = site ? { site } : {};
  const call = async (action, data) => (await httpsCallable(fns, 'erp')({ action, data, ...where, requestId: `demo-${Date.now()}-${++n}` })).data;
  const session = async (data = {}) => { await httpsCallable(fns, 'session')({ ...data, ...where }); await auth.currentUser.getIdToken(true); };
  const rows = async (col) => (await getDocs(collection(db, site ? `tenants/${site}/${col}` : col))).docs.map((d) => ({ id: d.id, ...d.data() }));
  return { auth, call, session, rows };
}
async function setPassword(c, email) {
  await sendPasswordResetEmail(c.auth, email);
  const body = await (await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  await confirmPasswordReset(c.auth, body.oobCodes.filter((x) => x.email === email && x.requestType === 'PASSWORD_RESET').at(-1).oobCode, PASSWORD);
  await signInWithEmailAndPassword(c.auth, email, PASSWORD);
}

/** Features that need existing sales, purchases, jobs and attendance. */
async function finish(admin, employeeId) {
  const [supplier] = await admin.rows('suppliers');
  const purchase = (await admin.rows('purchases'))[0];
  await admin.call('supplierReturn', { purchaseId: purchase.id, variantId: purchase.items[0].variantId, qty: 1, reason: 'Damaged piece (sample)' });
  await admin.call('paySupplier', { supplierId: supplier.id, amount: 1000, method: 'bank' });
  const owing = (await admin.rows('customers')).find((c) => c.balance > 1000);
  await admin.call('receivePayment', { customerId: owing.id, amount: 1000, method: 'easypaisa' });
  const job = (await admin.rows('alterations')).find((a) => a.status === 'Received');
  await admin.call('setAlterationStatus', { id: job.id, status: 'In Progress' });
  await admin.call('alterationPayment', { id: job.id, amount: 200, method: 'cash' });
  // One job for each tab: overdue, ready for pickup and delivered.
  for (const [alterationType, status, due] of [['Late job (sample)', 'Pending', yesterday], ['Ready job (sample)', 'Ready for Pickup', today], ['Finished job (sample)', 'Delivered', today]]) {
    const added = await admin.call('saveAlteration', { customerName: 'Walk-in (sample)', phone: '03004444444', alterationType, charges: 300, receivedDate: yesterday, expectedDate: due, workerId: '' });
    const id = added.id;
    if (status === 'Delivered') await admin.call('alterationPayment', { id, amount: 300, method: 'cash' });
    await admin.call('setAlterationStatus', { id, status });
  }
  const [variant] = await admin.rows('product_variants');
  await admin.call('adjustStock', { variantId: variant.id, type: 'damage', qty: 1, reason: 'Broken in display (sample)' });
  const leave = (await admin.rows('leave_requests')).find((l) => l.status === 'pending');
  if (leave) await admin.call('decideLeave', { id: leave.id, approve: true });
  await admin.call('markAttendance', { employeeId, date: yesterday, status: 'late', checkIn: '10:15', checkOut: '20:00', reason: 'Register entry (sample)' });
  const late = (await admin.rows('attendance')).find((a) => a.date === yesterday);
  await admin.call('decideDeduction', { id: late.id, approve: true, amount: 100, reason: 'Late arrival (sample)' });
  const cash = (await admin.rows('accounts')).find((a) => a.id === 'cash');
  await admin.call('closeCash', { counted: cash.balance, note: 'Evening count (sample)' });
}

const SHOPS = [
  {
    slug: 'ali-mobiles', template: 'mobile', shopName: 'Ali Mobiles', ownerName: 'Ali Raza', owner: 'mobile.owner@example.test', staff: 'mobile.cashier@example.test', buyer: 'mobile.customer@example.test',
    address: 'Hall Road, Lahore', supplier: 'Hafeez Centre Traders', job: 'Screen replacement (sample)', item: 'IMEI 000000000000000',
    products: [['Galaxy A15', 'Smartphones', 'Black', '128GB', 42000, 47500], ['Redmi 13C', 'Smartphones', 'Blue', '128GB', 31000, 35500], ['Fast Charger 25W', 'Chargers & Cables', 'White', 'Type-C', 900, 1500], ['Wireless Earbuds', 'Handsfree & Earbuds', 'Black', 'Standard', 1800, 2800]],
  },
  {
    slug: 'pak-water', template: 'water', shopName: 'Pak Water Filters', ownerName: 'Usman Tariq', owner: 'water.owner@example.test', staff: 'water.cashier@example.test', buyer: 'water.customer@example.test',
    address: 'Saddar, Rawalpindi', supplier: 'Clear Flow Imports', job: 'Cartridge change at home (sample)', item: 'Unit RO-7 (sample)',
    products: [['RO Plant 7 Stage', 'Domestic Filters', 'RO', '75 GPD', 18000, 26000], ['Sediment Cartridge', 'Filter Cartridges', 'PP', '10 inch', 180, 350], ['RO Membrane', 'Membranes', 'TFC', '75 GPD', 1900, 3200], ['Booster Pump', 'Pumps & Motors', 'DC', '24V', 2600, 4200]],
  },
];

const platform = client('platform');
await signInWithEmailAndPassword(platform.auth, OWNER, PASSWORD);
await platform.session();

// The clothing shop: its employee was created by the first script.
await finish(platform, (await platform.rows('employees'))[0].id);
console.log('Clothing shop: every feature has an example.');

for (const s of SHOPS) {
  await platform.call('createSite', { slug: s.slug, template: s.template, shopName: s.shopName, ownerName: s.ownerName, ownerEmail: s.owner, phone: '03000000000', address: s.address, tagline: '' });
  const admin = client('owner', s.slug);
  await setPassword(admin, s.owner);
  await admin.session();

  const supplier = await admin.call('saveSupplier', { name: s.supplier, phone: '03001111111' });
  for (const [name, category, color, size, cost, price] of s.products) {
    await admin.call('saveProduct', { name, category, supplierId: supplier.id, supplierName: s.supplier, variants: [{ color, size, purchasePrice: cost, sellingPrice: price, minStock: 3, openingQty: 15 }] });
  }
  const variants = await admin.rows('product_variants');
  const cheap = variants.reduce((a, b) => (a.sellingPrice < b.sellingPrice ? a : b));
  await admin.call('cashMovement', { type: 'opening_balance', accountId: 'cash', amount: 100000, description: 'Opening cash' });

  const emp = await admin.call('saveEmployee', { name: 'Bilal Ahmed', phone: '03002222222', jobTitle: 'Cashier', joiningDate: today, salary: 40000, salaryType: 'monthly' });
  await admin.call('createStaffUser', { employeeId: emp.id, email: s.staff, role: 'cashier' });
  const staff = client('staff', s.slug);
  await setPassword(staff, s.staff);
  await staff.session();

  const buyer = client('buyer', s.slug);
  await createUserWithEmailAndPassword(buyer.auth, s.buyer, PASSWORD);
  await buyer.session({ name: 'Hina Malik', phone: '03113333333' });
  const customerId = buyer.auth.currentUser.uid;
  await admin.call('addKhataEntry', { customerId, type: 'purchase', date: '2026-10-05', amount: 15000, description: 'Old bill (sample)' });
  await admin.call('addKhataEntry', { customerId, type: 'payment', date: '2026-10-20', amount: 5000, description: 'Cash received (sample)' });
  await admin.call('createSale', { customerId, items: [{ variantId: variants[0].id, qty: 2 }], payments: [{ method: 'cash', amount: variants[0].sellingPrice }] });
  const walkIn = await admin.call('createSale', { items: [{ variantId: cheap.id, qty: 2 }], payments: [{ method: 'jazzcash', amount: cheap.sellingPrice * 2 }] });
  await admin.call('createReturn', { saleId: walkIn.id, items: [{ variantId: cheap.id, qty: 1, condition: 'good' }], reason: 'Wrong item (sample)', settlement: 'refund' });
  await admin.call('createPurchase', { supplierId: supplier.id, purchaseDate: today, items: [{ variantId: cheap.id, qty: 20, unitCost: cheap.sellingPrice / 2 }], paid: 1000 });
  await admin.call('saveAlteration', { customerId, customerName: 'Hina Malik', phone: '03113333333', alterationType: s.job, designNumber: s.item, charges: 800, receivedDate: today, expectedDate: today, workerId: '' });
  await admin.call('addExpense', { name: 'Electricity bill (sample)', category: 'Electricity', amount: 3500, date: today });
  await admin.call('transfer', { from: 'cash', to: 'bank', amount: 10000 });
  await admin.call('recordVisit', { count: 4 });
  await staff.call('checkIn', {});
  await staff.call('requestLeave', { from: today, to: today, type: 'casual', reason: 'Family work (sample)' });
  await admin.call('addAdvance', { employeeId: emp.id, amount: 2000 });
  await admin.call('addAdjustment', { employeeId: emp.id, month: today.slice(0, 7), type: 'bonus', amount: 1500, reason: 'Sample bonus' });
  await finish(admin, emp.id);
  const payroll = await admin.call('generatePayroll', { employeeId: emp.id, from: today.slice(0, 8) + '01', to: today });
  await admin.call('approvePayroll', { id: payroll.id });
  await admin.call('paySalary', { id: payroll.id, amount: 5000 });
  console.log(`${s.shopName}: created at /s/${s.slug} with an example for every feature.`);
}
process.exit(0);
