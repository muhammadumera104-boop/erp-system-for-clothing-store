import { useState } from 'react';
import { money, pkDate, range, sum, type Role } from '../../shared/domain';
import { ExportButtons, PageHead, Table } from '../components/ui';
import { group, inRange, pnlFor, soldLines, type SoldLine } from '../lib/analytics';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import type { Cell, Sheet } from '../lib/export';

const ALL: Role[] = ['admin', 'accountant', 'manager', 'inventory'];
const FIN: Role[] = ['admin', 'accountant', 'manager'];
const BOOK: Role[] = ['admin', 'accountant'];
const sheet = (title: string, head: string[], rows: Cell[][]): Sheet => ({ title, head, rows });
const units = (sales: Row[]) => sum(sales.flatMap((x) => x.items as { qty: number }[]), (i) => i.qty);

export default function Reports() {
  const { profile } = useAuth();
  const role = profile!.role;
  const has = (r: Role[]) => r.includes(role);
  const [from, setFrom] = useState(range('month')[0]);
  const [to, setTo] = useState(pkDate());
  const [report, setReport] = useState('');

  const d = {
    sales: useRows(has(FIN) ? 'sales' : null).rows, costs: useRows(has(FIN) ? 'sale_costs' : null).rows, returns: useRows(has(FIN) ? 'returns' : null).rows,
    expenses: useRows(has(FIN) ? 'expenses' : null).rows, payroll: useRows(has(BOOK) ? 'payroll' : null).rows, alterations: useRows(has(FIN) ? 'alterations' : null).rows,
    payments: useRows(has(FIN) ? 'payments' : null).rows, customers: useRows(has(FIN) ? 'customers' : null).rows, suppliers: useRows('suppliers').rows,
    variants: useRows('product_variants').rows, variantCosts: useRows('variant_costs').rows, attendance: useRows(has(FIN) ? 'attendance' : null).rows,
    salaryPayments: useRows(has(BOOK) ? 'salary_payments' : null).rows, closings: useRows(has(FIN) ? 'cash_closings' : null).rows,
    daily: useRows(has(FIN) ? 'daily_closings' : null).rows, purchases: useRows('purchases').rows,
  };
  const f = inRange(from, to);
  const lines = soldLines(d.sales.filter(f), d.costs);
  const cost = (id: string) => d.variantCosts.find((c) => c.id === id)?.cost ?? 0;
  const posted = () => d.expenses.filter((e) => f(e) && e.status === 'posted');

  const salesBy = (title: string, bucket: (date: string) => string) => {
    const keys = [...new Set([...d.sales.filter(f), ...d.returns.filter(f)].map((x) => bucket(x.date)))].sort();
    return sheet(title, ['Period', 'Invoices', 'Units', 'Gross', 'Discount', 'Returns', 'Net sales', 'Received on invoice', 'Balance'], keys.map((k) => {
      const s = d.sales.filter((x) => f(x) && bucket(x.date) === k), r = sum(d.returns.filter((x) => f(x) && bucket(x.date) === k), (x) => x.value);
      return [k, s.length, units(s), sum(s, (x) => x.gross), sum(s, (x) => x.discount), r, money(sum(s, (x) => x.gross) - sum(s, (x) => x.discount) - r), sum(s, (x) => x.paid), sum(s, (x) => x.balance)];
    }));
  };
  const profitBy = (title: string, bucket: (date: string) => string) => {
    const keys = new Set<string>();
    for (const x of [...d.sales, ...d.expenses, ...d.returns].filter(f)) keys.add(bucket(x.date));
    return sheet(title, ['Period', 'Net sales', 'COGS', 'Gross profit', 'Expenses', 'Net profit'], [...keys].sort().map((k) => {
      const pick = (rows: Row[]) => rows.filter((x) => x.date && bucket(x.date) === k);
      const p = pnlFor({ sales: pick(d.sales), costs: pick(d.costs), returns: pick(d.returns), expenses: pick(d.expenses), payroll: d.payroll.filter((x) => x.approvedOn && bucket(x.approvedOn) === k), alterations: d.alterations.filter((x) => x.deliveredDate && bucket(x.deliveredDate) === k) }, from, to);
      return [k, p.netSales, p.cogs, p.grossProfit, p.operatingExpenses, p.netProfit];
    }));
  };
  const lineProfit = (title: string, label: string, key: (l: SoldLine) => string) => sheet(title, [label, 'Units', 'Revenue', 'Cost', 'Profit'],
    [...new Set(lines.map(key))].map((k): Cell[] => { const g = lines.filter((l) => key(l) === k); const rev = sum(g, (l) => l.revenue), c = sum(g, (l) => l.cost); return [k, sum(g, (l) => l.qty), rev, c, money(rev - c)]; }).sort((a, b) => Number(b[4]) - Number(a[4])));
  const day = (x: string) => x, week = (x: string) => `Week of ${range('week', x)[0]}`, month = (x: string) => x.slice(0, 7), year = (x: string) => x.slice(0, 4);

  const reports: Record<string, { roles: Role[]; build: () => Sheet }> = {
    'Profit & loss statement': { roles: BOOK, build: () => { const p = pnlFor(d, from, to); return sheet('Profit & loss statement', ['Line', 'Amount (PKR)'], [['Gross sales', p.grossSales], ['Less: discounts', p.discounts], ['Less: returns', p.returns], ['Net sales', p.netSales], ['Cost of goods sold', p.cogs], ['Gross profit', p.grossProfit], ['Alteration income', p.otherIncome], ['Expenses', p.expenses], ['Payroll', p.payrollCost], ['Operating expenses', p.operatingExpenses], ['Net profit', p.netProfit], ['Net profit margin %', p.margin]]); } },
    'Daily sales': { roles: FIN, build: () => salesBy('Daily sales', day) },
    'Weekly sales': { roles: FIN, build: () => salesBy('Weekly sales', week) },
    'Monthly sales': { roles: FIN, build: () => salesBy('Monthly sales', month) },
    'Annual sales': { roles: FIN, build: () => salesBy('Annual sales', year) },
    'Daily profit': { roles: BOOK, build: () => profitBy('Daily profit', day) },
    'Weekly profit': { roles: BOOK, build: () => profitBy('Weekly profit', week) },
    'Monthly profit': { roles: BOOK, build: () => profitBy('Monthly profit', month) },
    'Annual profit': { roles: BOOK, build: () => profitBy('Annual profit', year) },
    'Design-wise profit': { roles: FIN, build: () => lineProfit('Design-wise profit', 'Design', (l) => l.designNumber) },
    'Category-wise profit': { roles: FIN, build: () => lineProfit('Category-wise profit', 'Category', (l) => l.category) },
    'Product-wise profit': { roles: FIN, build: () => lineProfit('Product-wise profit', 'Product', (l) => `${l.name} ${l.color} ${l.size}`) },
    'Daily expenses': { roles: FIN, build: () => sheet('Daily expenses', ['Date', 'Category', 'Name', 'Paid to', 'Method', 'Amount'], posted().map((e) => [e.date, e.category, e.name, e.paidTo, e.method, e.amount])) },
    'Monthly expenses': { roles: FIN, build: () => sheet('Monthly expenses', ['Month and category', 'Amount'], group(posted(), (e) => `${e.date.slice(0, 7)} · ${e.category}`, (e) => e.amount).map((x) => [x.name, x.value])) },
    'Inventory': { roles: ALL, build: () => sheet('Inventory', ['SKU', 'Product', 'Design', 'Color', 'Size', 'On hand', 'Reserved', 'Damaged', 'Min'], d.variants.map((v) => [v.sku, v.productName, v.designNumber, v.color, v.size, v.qty, v.reservedQty ?? 0, v.damagedQty ?? 0, v.minStock])) },
    'Stock valuation': { roles: ALL, build: () => sheet('Stock valuation', ['SKU', 'Product', 'Qty', 'Unit cost', 'Cost value', 'Retail value'], d.variants.map((v) => [v.sku, v.productName, v.qty, cost(v.id), money(v.qty * cost(v.id)), money(v.qty * v.sellingPrice)])) },
    'Best-selling designs': { roles: FIN, build: () => sheet('Best-selling designs', ['Design', 'Units'], group(lines, (l) => l.designNumber, (l) => l.qty).sort((a, b) => b.value - a.value).map((x) => [x.name, x.value])) },
    'Slow-moving products': { roles: FIN, build: () => sheet('Slow-moving products', ['SKU', 'Product', 'In stock', 'Sold in period'], d.variants.filter((v) => v.qty > 0).map((v): Cell[] => [v.sku, `${v.productName} ${v.color} ${v.size}`, v.qty, sum(lines.filter((l) => l.variantId === v.id), (l) => l.qty)]).sort((a, b) => Number(a[3]) - Number(b[3]))) },
    'Customer purchases': { roles: FIN, build: () => sheet('Customer purchases', ['Customer', 'Invoices', 'Total'], [...new Set(d.sales.filter(f).map((s) => String(s.customerName)))].map((n) => { const s = d.sales.filter((x) => f(x) && x.customerName === n); return [n, s.length, sum(s, (x) => x.total)]; })) },
    'Customer balances': { roles: FIN, build: () => sheet('Customer balances', ['Customer', 'Phone', 'Outstanding', 'Store credit'], d.customers.filter((c) => c.balance || c.storeCredit).map((c) => [c.name, c.phone, c.balance, c.storeCredit ?? 0])) },
    'Supplier balances': { roles: ALL, build: () => sheet('Supplier balances', ['Supplier', 'Phone', 'Purchased in period', 'You owe now'], d.suppliers.map((s) => [s.name, s.phone, sum(d.purchases.filter((p) => f(p) && p.supplierId === s.id && p.status === 'received'), (p) => p.total), s.balance])) },
    'Employee attendance': { roles: FIN, build: () => sheet('Employee attendance', ['Date', 'Employee', 'In', 'Out', 'Status', 'Late min'], d.attendance.filter(f).map((a) => [a.date, a.employeeName, a.checkIn, a.checkOut, a.status, a.lateMinutes])) },
    'Late arrivals': { roles: FIN, build: () => sheet('Late arrivals', ['Date', 'Employee', 'In', 'Late min', 'Decision', 'Deducted'], d.attendance.filter((a) => f(a) && a.status === 'late').map((a) => [a.date, a.employeeName, a.checkIn, a.lateMinutes, a.deductionStatus, a.approvedDeduction])) },
    'Payroll': { roles: BOOK, build: () => sheet('Payroll', ['Employee', 'From', 'To', 'Basic', 'Additions', 'Deductions', 'Advance', 'Net', 'Paid', 'Status'], d.payroll.filter((p) => p.from && p.to >= from && p.from <= to).map((p) => [p.employeeName, p.from, p.to, p.basic, p.bonus + p.overtime, p.lateDeduction + p.absenceDeduction + p.otherDeduction, p.advanceRecovery, p.net, p.paid, p.status])) },
    'Salary payments': { roles: BOOK, build: () => sheet('Salary payments', ['Date', 'Employee', 'Method', 'Amount'], d.salaryPayments.filter(f).map((p) => [p.date, p.employeeName, p.method, p.amount])) },
    'Alterations': { roles: FIN, build: () => sheet('Alterations', ['Job', 'Received', 'Customer', 'Worker', 'Expected', 'Status', 'Charges', 'Paid'], d.alterations.filter(f).map((a) => [a.alterationNo, a.date, a.customerName, a.workerName, a.expectedDate, a.status, a.charges, a.paid])) },
    'Returns': { roles: FIN, build: () => sheet('Returns', ['Return', 'Date', 'Invoice', 'Items', 'Reason', 'Value', 'Refunded', 'Credit'], d.returns.filter(f).map((r) => [r.returnNo, r.date, r.invoiceNo, (r.items as Row[]).map((i) => `${i.qty}x ${i.name} (${i.condition})`).join('; '), r.reason, r.value, r.refunded, r.credited])) },
    'Payment methods': { roles: FIN, build: () => sheet('Payment methods', ['Method', 'Received', 'Paid out'], [...new Set(d.payments.filter(f).map((p) => String(p.method)))].map((m) => [m, sum(d.payments.filter((p) => f(p) && p.method === m && p.direction === 'in'), (p) => p.amount), sum(d.payments.filter((p) => f(p) && p.method === m && p.direction === 'out'), (p) => p.amount)])) },
    'Cash closing': { roles: FIN, build: () => sheet('Cash closing', ['Date', 'Opening', 'Received', 'Paid out', 'Expected', 'Counted', 'Difference', 'Note'], d.closings.filter(f).map((c) => [c.date, c.opening, c.received, c.paidOut, c.expected, c.counted, c.difference, c.note])) },
    'Automated daily closing': { roles: FIN, build: () => sheet('Automated daily closing', ['Date', 'Invoices', 'Sales', 'Returns', 'Expenses', 'Money in', 'Money out'], d.daily.filter(f).map((c) => [c.date, c.invoices, c.sales, c.returns, c.expenses, c.moneyIn, c.moneyOut])) },
  };
  const names = Object.keys(reports).filter((n) => has(reports[n].roles));
  const current = names.includes(report) ? report : names[0];
  const data = reports[current].build();
  const rows = data.rows.map((r, i) => ({ id: String(i), r }));

  return (
    <>
      <PageHead title="Reports">
        <select aria-label="Report" value={current} onChange={(e) => setReport(e.target.value)}>{names.map((n) => <option key={n}>{n}</option>)}</select>
        <input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} />
      </PageHead>
      <div className="report-head"><h2>{current}</h2><span className="muted">{from} to {to} · PKR · recognised on invoice/expense date</span><ExportButtons sheet={() => data} subtitle={`${from} to ${to}`} /></div>
      {role === 'manager' && <p className="muted">Net profit including payroll is visible to the owner and accountant only.</p>}
      <Table key={current} rows={rows} empty="No records in this period" columns={data.head.map((h, i) => ({
        head: h, num: rows.length > 0 && rows.every((x) => typeof x.r[i] === 'number'),
        cell: (x: { r: Cell[] }) => (typeof x.r[i] === 'number' ? (x.r[i] as number).toLocaleString('en-PK') : x.r[i] || '—'),
        value: (x: { r: Cell[] }) => x.r[i] ?? '',
      }))} />
    </>
  );
}
