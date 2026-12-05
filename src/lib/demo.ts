// Example records for a demo website, entered through the same server actions a person uses.
import { collection, getDocs } from 'firebase/firestore';
import { addDays, pkDate } from '../../shared/domain';
import { api } from './api';
import { db } from './firebase';
import { at } from './tenant';

const rows = async (name: string) => (await getDocs(collection(db, at(name)))).docs.map((d) => ({ id: d.id, ...d.data() }) as any);

// name, category, first variant word, second, cost, price, picture
type Item = [string, string, string, string, number, number, string?];
const ITEMS: Record<string, Item[]> = {
  Alterations: [['Ramsha Mustard', "Women's Suits", 'Mustard', 'Unstitched', 2500, 3300, '/designs/mustard.webp'], ['Ramsha Navy', "Women's Suits", 'Navy', 'Unstitched', 2500, 3300, '/designs/navy.webp'], ['Ramsha Teal', "Women's Suits", 'Teal', 'Unstitched', 2500, 3300, '/designs/teal.webp'], ['Cotton Kurta', 'Kurta', 'White', 'M', 900, 1850]],
  Repairs: [['Galaxy A15', 'Smartphones', 'Black', '128GB', 42000, 47500], ['Redmi 13C', 'Smartphones', 'Blue', '128GB', 31000, 35500], ['Fast Charger 25W', 'Chargers & Cables', 'White', 'Type-C', 900, 1500], ['Wireless Earbuds', 'Handsfree & Earbuds', 'Black', 'Standard', 1800, 2800]],
  'Installation & Service': [['RO Plant 7 Stage', 'Domestic Filters', 'RO', '75 GPD', 18000, 26000], ['Sediment Cartridge', 'Filter Cartridges', 'PP', '10 inch', 180, 350], ['RO Membrane', 'Membranes', 'TFC', '75 GPD', 1900, 3200], ['Booster Pump', 'Pumps & Motors', 'DC', '24V', 2600, 4200]],
};

export async function loadDemoData(jobs: string, step: (text: string) => void) {
  const today = pkDate(), yesterday = addDays(today, -1);
  step('Products and suppliers');
  const supplier = await api('saveSupplier', { name: 'Sample Traders', phone: '03000000000' });
  for (const [name, category, color, size, purchasePrice, sellingPrice, imageUrl] of ITEMS[jobs] ?? ITEMS.Alterations) {
    await api('saveProduct', { name, category, supplierId: supplier.id, supplierName: 'Sample Traders', imageUrl: imageUrl ?? '', variants: [{ color, size, purchasePrice, sellingPrice, minStock: 3, openingQty: 15 }] });
  }
  const variants = await rows('product_variants');
  const cheap = variants.reduce((a, b) => (a.sellingPrice < b.sellingPrice ? a : b));
  const main = variants.find((v) => v.id !== cheap.id)!;
  await api('cashMovement', { type: 'opening_balance', accountId: 'cash', amount: 100000, description: 'Opening cash (sample)' });

  step('Customer, bills and returns');
  const buyer = await api('saveCustomer', { name: 'Sample Buyer', phone: '03000000001' });
  await api('addKhataEntry', { customerId: buyer.id, type: 'purchase', date: addDays(today, -60), amount: 45000, description: 'Old bill (sample)' });
  await api('addKhataEntry', { customerId: buyer.id, type: 'payment', date: addDays(today, -40), amount: 20000, description: 'Cash received (sample)' });
  await api('createSale', { customerId: buyer.id, items: [{ variantId: main.id, qty: 2 }], payments: [{ method: 'cash', amount: main.sellingPrice }] });
  const walkIn = await api('createSale', { items: [{ variantId: cheap.id, qty: 2 }], payments: [{ method: 'jazzcash', amount: cheap.sellingPrice * 2 }] });
  await api('createReturn', { saleId: walkIn.id, items: [{ variantId: cheap.id, qty: 1, condition: 'good' }], reason: 'Size or model (sample)', settlement: 'refund' });
  await api('receivePayment', { customerId: buyer.id, amount: 1000, method: 'easypaisa' });
  await api('recordVisit', { count: 6 });

  step('Purchases, stock and jobs');
  const purchase = await api('createPurchase', { supplierId: supplier.id, purchaseDate: today, items: [{ variantId: cheap.id, qty: 20, unitCost: Math.round(cheap.sellingPrice / 2) }], paid: 1000 });
  const bought = (await rows('purchases')).find((p) => p.id === purchase.id) ?? (await rows('purchases'))[0];
  await api('supplierReturn', { purchaseId: bought.id, variantId: cheap.id, qty: 1, reason: 'Damaged piece (sample)' });
  await api('paySupplier', { supplierId: supplier.id, amount: 1000, method: 'cash' });
  await api('adjustStock', { variantId: main.id, type: 'damage', qty: 1, reason: 'Broken in display (sample)' });
  for (const [alterationType, status, due] of [['New job (sample)', '', today], ['Late job (sample)', 'Pending', yesterday], ['Ready job (sample)', 'Ready for Pickup', today], ['Finished job (sample)', 'Delivered', today]]) {
    const job = await api('saveAlteration', { customerId: buyer.id, customerName: 'Sample Buyer', phone: '03000000001', alterationType, charges: 500, receivedDate: yesterday, expectedDate: due, workerId: '' });
    if (status === 'Delivered') await api('alterationPayment', { id: job.id, amount: 500, method: 'cash' });
    if (status) await api('setAlterationStatus', { id: job.id, status });
  }

  step('Expenses, staff and salary');
  await api('addExpense', { name: 'Electricity bill (sample)', category: 'Electricity', amount: 3500, date: today });
  await api('transfer', { from: 'cash', to: 'bank', amount: 10000 });
  const emp = await api('saveEmployee', { name: 'Sample Worker', phone: '03000000002', jobTitle: 'Salesperson', joiningDate: addDays(today, -30), salary: 40000, salaryType: 'monthly' });
  await api('markAttendance', { employeeId: emp.id, date: yesterday, status: 'late', checkIn: '10:15', checkOut: '20:00', reason: 'Register entry (sample)' });
  const late = (await rows('attendance'))[0];
  await api('decideDeduction', { id: late.id, approve: true, amount: 100, reason: 'Late arrival (sample)' });
  await api('addAdvance', { employeeId: emp.id, amount: 2000 });
  await api('addAdjustment', { employeeId: emp.id, month: today.slice(0, 7), type: 'bonus', amount: 1500, reason: 'Sample bonus' });
  const payroll = await api('generatePayroll', { employeeId: emp.id, from: addDays(today, -30), to: today });
  await api('approvePayroll', { id: payroll.id });
  await api('paySalary', { id: payroll.id, amount: 5000 });
  const cash = (await rows('accounts')).find((a) => a.id === 'cash');
  await api('closeCash', { counted: cash.balance, note: 'Evening count (sample)' });
}
