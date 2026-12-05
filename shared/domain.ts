// Business rules shared by the web app and Cloud Functions. Pure code: no Firebase imports.

export const STAFF_ROLES = ['admin', 'manager', 'cashier', 'salesperson', 'inventory', 'accountant', 'tailor', 'delivery'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export type Role = StaffRole | 'customer';

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin', manager: 'Manager', cashier: 'Cashier', salesperson: 'Salesperson',
  inventory: 'Inventory Manager', accountant: 'Accountant', tailor: 'Tailor / Alteration Worker',
  delivery: 'Delivery Worker', customer: 'Customer',
};

const A: Role[] = ['admin'];
const AM: Role[] = ['admin', 'manager'];
const SELL: Role[] = ['admin', 'manager', 'cashier', 'salesperson'];
const COUNTER: Role[] = ['admin', 'manager', 'cashier'];
const STOCK: Role[] = ['admin', 'manager', 'inventory'];
const MONEY: Role[] = ['admin', 'accountant'];
const STAFF: Role[] = [...STAFF_ROLES];

/** Which roles may call which server action. Enforced server-side. */
export const ACTIONS: Record<string, Role[]> = {
  createStaffUser: A, setUserRole: A, setUserActive: A, inviteCustomer: AM, saveSettings: A, saveAccount: A, exportBackup: A,
  saveProduct: STOCK, archiveProduct: STOCK, adjustStock: STOCK, importProducts: STOCK,
  saveCustomer: SELL, recordVisit: SELL, receivePayment: [...COUNTER, 'accountant'], createSale: SELL, addKhataEntry: A,
  saveSupplier: [...STOCK, 'accountant'], createPurchase: STOCK, receivePurchase: STOCK, supplierReturn: STOCK, paySupplier: [...AM, 'accountant'],
  saveAlteration: SELL, setAlterationStatus: [...SELL, 'tailor'], alterationPayment: COUNTER,
  createReturn: COUNTER,
  addExpense: [...AM, 'accountant'], reverseExpense: MONEY,
  saveEmployee: A, checkIn: STAFF, checkOut: STAFF, markAttendance: AM, decideDeduction: A,
  requestLeave: STAFF, decideLeave: AM,
  addAdvance: MONEY, addAdjustment: A, generatePayroll: MONEY, approvePayroll: A, discardPayroll: MONEY, paySalary: MONEY,
  cashMovement: MONEY, transfer: MONEY, reverseTransaction: A, closeCash: [...COUNTER, 'accountant'],
  markRead: STAFF,
};
export const can = (role: Role | undefined, action: string) => !!role && !!ACTIONS[action]?.includes(role);

export const PAYMENT_METHODS = ['cash', 'bank', 'card', 'jazzcash', 'easypaisa', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const METHOD_ACCOUNT: Record<PaymentMethod, string> = { cash: 'cash', bank: 'bank', card: 'bank', jazzcash: 'jazzcash', easypaisa: 'easypaisa', other: 'cash' };
export const DEFAULT_ACCOUNTS = [
  { id: 'cash', name: 'Cash in Hand', type: 'cash' }, { id: 'bank', name: 'Bank Account', type: 'bank' },
  { id: 'jazzcash', name: 'JazzCash', type: 'wallet' }, { id: 'easypaisa', name: 'Easypaisa', type: 'wallet' },
];

export const CATEGORIES = ["Men's Suits", "Women's Suits", 'Unstitched Suits', 'Stitched Suits', 'Shalwar Kameez', 'Kurta', 'Shirts', 'Trousers', 'Dupattas', 'Accessories'];
export const EXPENSE_CATEGORIES = ['Rent', 'Electricity', 'Gas', 'Internet', 'Water', 'Salaries', 'Transportation', 'Packaging', 'Cleaning', 'Maintenance', 'Repairs', 'Marketing', 'Food', 'Alteration Work', 'Other'];
export const ALTERATION_STATUSES = ['Received', 'Pending', 'In Progress', 'Completed', 'Ready for Pickup', 'Delivered', 'Cancelled'] as const;
export const ALTERATION_OPEN = ['Received', 'Pending', 'In Progress'];

export interface Settings {
  shopName: string; phone: string; address: string; invoiceFooter: string;
  categories: string[]; expenseCategories: string[];
  taxPercent: number; maxStaffDiscountPercent: number; allowNegativeStock: boolean;
  loyaltyPer100: number; loyaltyValue: number;
  officeStart: string; officeEnd: string; graceMinutes: number; workingDays: number[];
  latePolicy: 'manual' | 'fixed' | 'perMinute'; lateFixedAmount: number; latePerMinute: number;
  absenceDeductionPerDay: number;
  attendanceMode: 'self' | 'shop' | 'both';
  geofence: { enabled: boolean; lat: number; lng: number; radiusM: number };
  salaryDay: number;
}
export const DEFAULT_SETTINGS: Settings = {
  shopName: 'My Clothing Shop', phone: '', address: '', invoiceFooter: 'Thank you for shopping with us!',
  categories: CATEGORIES, expenseCategories: EXPENSE_CATEGORIES,
  taxPercent: 0, maxStaffDiscountPercent: 10, allowNegativeStock: false,
  loyaltyPer100: 1, loyaltyValue: 1,
  officeStart: '09:00', officeEnd: '20:00', graceMinutes: 10, workingDays: [1, 2, 3, 4, 5, 6],
  latePolicy: 'manual', lateFixedAmount: 0, latePerMinute: 0, absenceDeductionPerDay: 0,
  attendanceMode: 'both', geofence: { enabled: false, lat: 0, lng: 0, radiusM: 150 }, salaryDay: 1,
};

export const money = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const sum = <T>(rows: T[], f: (r: T) => number) => money(rows.reduce((t, r) => t + (f(r) || 0), 0));

// ---- Pakistan Standard Time (UTC+5, no daylight saving) ----
const PKT = 5 * 3600_000;
export const pkDate = (d: Date = new Date()) => new Date(d.getTime() + PKT).toISOString().slice(0, 10);
export const pkTime = (d: Date = new Date()) => new Date(d.getTime() + PKT).toISOString().slice(11, 16);
export const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
export const weekday = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay();
export const minutesOf = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

export type RangeKey = 'today' | 'yesterday' | 'week' | 'month' | 'year' | 'custom';
export function range(key: RangeKey, today = pkDate()): [string, string] {
  if (key === 'yesterday') return [addDays(today, -1), addDays(today, -1)];
  if (key === 'week') return [addDays(today, -((weekday(today) + 6) % 7)), today];
  if (key === 'month') return [today.slice(0, 8) + '01', today];
  if (key === 'year') return [today.slice(0, 5) + '01-01', today];
  return [today, today];
}

// ---- Attendance ----
/** Minutes beyond the grace period: max(0, checkIn - start - grace). */
export const lateMinutes = (checkIn: string, start: string, grace: number) => Math.max(0, minutesOf(checkIn) - minutesOf(start) - grace);
export function lateProposal(minutes: number, s: Pick<Settings, 'latePolicy' | 'lateFixedAmount' | 'latePerMinute'>) {
  if (minutes <= 0) return 0;
  if (s.latePolicy === 'fixed') return money(s.lateFixedAmount);
  if (s.latePolicy === 'perMinute') return money(minutes * s.latePerMinute);
  return 0;
}

// ---- Invoice ----
export interface LineInput { qty: number; unitPrice: number; discount?: number }
export function invoiceTotals(lines: LineInput[], invoiceDiscount = 0, taxPercent = 0) {
  const gross = sum(lines, (l) => l.qty * l.unitPrice);
  const lineDiscount = sum(lines, (l) => l.discount || 0);
  const discount = money(lineDiscount + invoiceDiscount);
  const taxable = money(gross - discount);
  const tax = money((taxable * taxPercent) / 100);
  return { gross, discount, tax, total: money(taxable + tax) };
}

// ---- Payroll ----
export interface PayrollInput {
  salaryType: 'monthly' | 'weekly' | 'daily'; salary: number; daysPresent: number;
  bonus: number; overtime: number; lateDeduction: number; absenceDeduction: number; otherDeduction: number;
  advanceOutstanding: number; installment: number;
}
export function computePayroll(i: PayrollInput) {
  const basic = money(i.salaryType === 'daily' ? i.salary * i.daysPresent : i.salary);
  const beforeAdvance = money(basic + i.bonus + i.overtime - i.lateDeduction - i.absenceDeduction - i.otherDeduction);
  const wanted = i.installment > 0 ? Math.min(i.installment, i.advanceOutstanding) : i.advanceOutstanding;
  const advanceRecovery = money(Math.max(0, Math.min(wanted, beforeAdvance)));
  return { basic, advanceRecovery, net: money(Math.max(0, beforeAdvance - advanceRecovery)) };
}

// ---- Profit and loss ----
export interface PnlInput {
  sales: { gross: number; discount: number; total: number; tax: number }[];
  saleCosts: { cost: number }[];
  returns: { value: number; restockedCost: number }[];
  expenses: { amount: number; status?: string }[];
  payrolls: { basic: number; bonus: number; overtime: number; lateDeduction: number; absenceDeduction: number; otherDeduction: number }[];
  alterations: { charges: number }[];
}
export function profitAndLoss(i: PnlInput) {
  const grossSales = sum(i.sales, (s) => s.gross);
  const discounts = sum(i.sales, (s) => s.discount);
  const returns = sum(i.returns, (r) => r.value);
  const netSales = money(grossSales - discounts - returns);
  const cogs = money(sum(i.saleCosts, (c) => c.cost) - sum(i.returns, (r) => r.restockedCost));
  const grossProfit = money(netSales - cogs);
  const otherIncome = sum(i.alterations, (a) => a.charges);
  const expenses = sum(i.expenses.filter((e) => e.status !== 'reversed'), (e) => e.amount);
  // Salary cost is recognised when payroll is approved; advances are loans, not expense.
  const payrollCost = sum(i.payrolls, (p) => p.basic + p.bonus + p.overtime - p.lateDeduction - p.absenceDeduction - p.otherDeduction);
  const operatingExpenses = money(expenses + payrollCost);
  const netProfit = money(grossProfit + otherIncome - operatingExpenses);
  return { grossSales, discounts, returns, netSales, cogs, grossProfit, otherIncome, expenses, payrollCost, operatingExpenses, netProfit, margin: netSales ? money((netProfit / netSales) * 100) : 0 };
}
