// Demo data for the LOCAL EMULATORS ONLY (project demo-shop-erp). It cannot reach production.
// Usage: start the emulators, then run `node scripts/seed-emulator.mjs`.
// Test logins (emulator only): owner = the admin email, cashier@example.test, customer@example.test
// Test password: Emulator-only-123
import { initializeApp } from 'firebase/app';
import { applyActionCode, confirmPasswordReset, connectAuthEmulator, createUserWithEmailAndPassword, getAuth, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

const PROJECT = 'demo-shop-erp', PASSWORD = 'Emulator-only-123', OWNER = 'muhammadumera104@gmail.com';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
let n = 0;
function client(name) {
  const app = initializeApp({ apiKey: 'demo-key', projectId: PROJECT, appId: 'demo' }, name);
  const auth = getAuth(app), fns = getFunctions(app, 'asia-south1');
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  const call = async (action, data) => (await httpsCallable(fns, 'erp')({ action, data, requestId: `seed-${Date.now()}-${++n}` })).data;
  const session = async (data = {}) => { const r = (await httpsCallable(fns, 'session')(data)).data; await auth.currentUser.getIdToken(true); return r; };
  return { auth, call, session };
}
const oob = async (email, type) => {
  const body = await (await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  return body.oobCodes.filter((c) => c.email === email && c.requestType === type).at(-1).oobCode;
};

await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });

const admin = client('admin');
await createUserWithEmailAndPassword(admin.auth, OWNER, PASSWORD);
await admin.session();
await sendEmailVerification(admin.auth.currentUser);
await applyActionCode(admin.auth, await oob(OWNER, 'VERIFY_EMAIL'));
await admin.auth.currentUser.reload();
await admin.auth.currentUser.getIdToken(true);
await admin.session();

const supplier = await admin.call('saveSupplier', { name: 'Faisalabad Textiles', phone: '03001234567' });
const catalogue = [
  ['Lawn 3-Piece Gulbahar', 'D-101', "Women's Suits", 2200, 3800], ['Khaddar Winter Suit', 'D-205', "Women's Suits", 2600, 4500],
  ['Cotton Kurta', 'K-11', 'Kurta', 900, 1850], ['Wash & Wear Shalwar Kameez', 'M-30', "Men's Suits", 1900, 3200],
];
for (const [name, designNumber, category, cost, price] of catalogue) {
  await admin.call('saveProduct', { name, designNumber, category, supplierId: supplier.id, supplierName: 'Faisalabad Textiles', variants: ['M', 'L'].map((size) => ({ color: 'Maroon', size, purchasePrice: cost, sellingPrice: price, minStock: 3, openingQty: size === 'M' ? 12 : 2 })) });
}
await admin.call('cashMovement', { type: 'opening_balance', accountId: 'cash', amount: 50000, description: 'Opening cash' });

const emp = await admin.call('saveEmployee', { name: 'Ali Raza', phone: '03000000001', jobTitle: 'Cashier', joiningDate: today, salary: 35000, salaryType: 'monthly' });
await admin.call('createStaffUser', { employeeId: emp.id, email: 'cashier@example.test', role: 'cashier' });
const cashier = client('cashier');
await sendPasswordResetEmail(cashier.auth, 'cashier@example.test');
await confirmPasswordReset(cashier.auth, await oob('cashier@example.test', 'PASSWORD_RESET'), PASSWORD);
await signInWithEmailAndPassword(cashier.auth, 'cashier@example.test', PASSWORD);
await cashier.session();

const customer = client('customer');
await createUserWithEmailAndPassword(customer.auth, 'customer@example.test', PASSWORD);
await customer.session({ name: 'Sara Khan', phone: '03110000000' });
console.log('Seeded demo data into the emulator.');
process.exit(0);
