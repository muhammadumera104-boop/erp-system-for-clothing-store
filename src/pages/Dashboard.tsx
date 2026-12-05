import { useState, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { addDays, ALTERATION_OPEN, pkDate, range, sum, type RangeKey } from '../../shared/domain';
import { Card, PageHead, Stat } from '../components/ui';
import { group, inRange, pnlFor, soldLines, top } from '../lib/analytics';
import { useAuth } from '../lib/auth';
import { useRows } from '../lib/data';
import { useSite } from '../lib/site';
import { compact, rs } from '../lib/format';
import { useT } from '../lib/i18n';

const COLORS = ['#8d2b45', '#c99a3e', '#2f4b8f', '#2d7d6b', '#a8632c', '#6b4c8a', '#5c7a2e', '#7b7f8c'];
type Datum = { name: string; value: number };
const tip = { contentStyle: { background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 10, color: 'var(--text)' } };

function Chart({ title, data, kind, wide, money = true }: { title: string; data: Datum[]; kind: 'area' | 'bar' | 'pie' | 'hbar'; wide?: boolean; money?: boolean }) {
  const format = (v: unknown) => (money ? rs(Number(v)) : String(v));
  const x = { fontSize: 11, stroke: 'var(--muted)' };
  let body: ReactNode;
  if (!data.some((d) => d.value)) body = <p className="empty">No data for this period</p>;
  else body = (
    <div dir="ltr"><ResponsiveContainer width="100%" height={240}>
      {kind === 'area' ? (
        <AreaChart data={data}>
          <defs><linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c99a3e" stopOpacity={0.55} /><stop offset="1" stopColor="#c99a3e" stopOpacity={0} /></linearGradient></defs>
          <CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="name" {...x} /><YAxis {...x} tickFormatter={compact} /><Tooltip {...tip} formatter={format} />
          <Area dataKey="value" name="Amount" stroke="#c99a3e" strokeWidth={2} fill="url(#gold)" />
        </AreaChart>
      ) : kind === 'pie' ? (
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={52} outerRadius={85} paddingAngle={2}>{data.map((d, i) => <Cell key={d.name} fill={COLORS[i % COLORS.length]} />)}</Pie>
          <Tooltip {...tip} formatter={format} /><Legend wrapperStyle={{ fontSize: 12 }} />
        </PieChart>
      ) : (
        <BarChart data={data} layout={kind === 'hbar' ? 'vertical' : 'horizontal'}>
          <CartesianGrid stroke="var(--line)" vertical={kind === 'hbar'} horizontal={kind === 'bar'} />
          {kind === 'hbar' ? <><XAxis type="number" {...x} tickFormatter={compact} /><YAxis type="category" dataKey="name" width={110} {...x} /></> : <><XAxis dataKey="name" {...x} /><YAxis {...x} tickFormatter={compact} /></>}
          <Tooltip {...tip} formatter={format} cursor={{ fill: 'var(--line)', opacity: 0.4 }} />
          <Bar dataKey="value" name={money ? 'Amount' : 'Quantity'} radius={4}>{data.map((d, i) => <Cell key={d.name} fill={d.value < 0 ? '#b3364a' : kind === 'hbar' ? COLORS[1] : COLORS[i % 2 ? 2 : 0]} />)}</Bar>
        </BarChart>
      )}
    </ResponsiveContainer></div>
  );
  return <Card title={title} wide={wide}>{body}</Card>;
}

export default function Dashboard() {
  const { profile, user } = useAuth();
  const t = useT();
  const role = profile!.role;
  const books = ['admin', 'accountant'].includes(role);
  const finance = ['admin', 'accountant', 'manager'].includes(role);
  const stockRole = ['admin', 'manager', 'inventory', 'accountant'].includes(role);
  const selling = role !== 'inventory';
  const [key, setKey] = useState<RangeKey>('today');
  const [custom, setCustom] = useState<[string, string]>([addDays(pkDate(), -30), pkDate()]);
  const [from, to] = key === 'custom' ? custom : range(key);

  const sales = useRows(selling ? 'sales' : null, role === 'salesperson' ? [['createdBy', '==', user!.uid]] : []).rows;
  const costs = useRows(finance ? 'sale_costs' : null).rows;
  const returns = useRows(finance || role === 'cashier' ? 'returns' : null).rows;
  const payments = useRows(finance || role === 'cashier' ? 'payments' : null).rows;
  const expenses = useRows(finance ? 'expenses' : null).rows;
  const payroll = useRows(books ? 'payroll' : null).rows;
  const clothing = useSite().template.jobs === 'Alterations';
  const alterations = useRows(selling ? 'alterations' : null).rows;
  const accounts = useRows(books ? 'accounts' : null).rows;
  const txs = useRows(books ? 'financial_transactions' : null).rows;
  const customers = useRows(selling ? 'customers' : null).rows;
  const suppliers = useRows(stockRole ? 'suppliers' : null).rows;
  const variants = useRows('product_variants').rows.filter((v) => v.status === 'active');
  const employees = useRows(finance ? 'employees' : null).rows;
  const footfall = useRows(selling ? 'footfall' : null).rows;
  const movements = useRows(stockRole ? 'inventory_movements' : null).rows;

  const f = inRange(from, to);
  const net = (k: RangeKey) => { const g = inRange(...range(k)); return rs(sum(sales.filter(g), (s) => s.total) - sum(returns.filter(g), (r) => r.value)); };
  const periodSales = sales.filter(f), periodReturns = returns.filter(f);
  const p = pnlFor({ sales, costs, returns, expenses, payroll, alterations }, from, to);
  const lines = soldLines(periodSales, costs);
  const flows = txs.filter((x) => f(x) && x.type !== 'transfer' && x.type !== 'reversal' && !x.reversed);

  const days: string[] = [];
  for (let d = from === to ? addDays(to, -13) : from; d <= to && days.length < 366; d = addDays(d, 1)) days.push(d);
  const daily = days.map((d) => ({ name: d.slice(5), value: sum(sales.filter((s) => s.date === d), (s) => s.total) }));
  const weekly = Array.from({ length: 8 }, (_, i) => addDays(range('week')[0], (i - 7) * 7)).map((w) => ({ name: w.slice(5), value: sum(sales.filter((s) => s.date >= w && s.date <= addDays(w, 6)), (s) => s.total) }));
  const year = pkDate().slice(0, 4);
  const monthly = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => ({ name: m, value: sum(sales.filter((s) => s.date.startsWith(`${year}-${m}`)), (s) => s.total) }));
  const annual = [...new Set(sales.map((s) => String(s.date).slice(0, 4)).concat(year))].sort().map((y) => ({ name: y, value: sum(sales.filter((s) => s.date.startsWith(y)), (s) => s.total) }));
  const activeAlterations = alterations.filter((a) => ALTERATION_OPEN.includes(a.status)).length;

  return (
    <>
      <PageHead title="Dashboard">
        <select aria-label="Date range" value={key} onChange={(e) => setKey(e.target.value as RangeKey)}>
          {([['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['custom', 'Custom']] as const).map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
        </select>
        {key === 'custom' && <><input type="date" aria-label="From" value={custom[0]} onChange={(e) => setCustom([e.target.value, custom[1]])} /><input type="date" aria-label="To" value={custom[1]} onChange={(e) => setCustom([custom[0], e.target.value])} /></>}
      </PageHead>

      {selling && <div className="stats">
        <Stat label="Today's sales" value={net('today')} tone="gold" /><Stat label="Yesterday's sales" value={net('yesterday')} />
        <Stat label="Weekly sales" value={net('week')} /><Stat label="Monthly sales" value={net('month')} /><Stat label="Annual sales" value={net('year')} />
      </div>}

      <h2 className="section">{t('Selected period')}</h2>
      <div className="stats">
        {selling && <>
          <Stat label="Total revenue" value={rs(sum(periodSales, (s) => s.total))} />
          <Stat label="Total bills" value={periodSales.length} />
          <Stat label={clothing ? 'Suits sold' : 'Items sold'} value={sum(periodSales.flatMap((s) => s.items as { qty: number }[]), (i) => i.qty)} />
          <Stat label="Discounts" value={rs(sum(periodSales, (s) => s.discount))} />
          <Stat label="Returns" value={`${periodReturns.length} · ${rs(sum(periodReturns, (r) => r.value))}`} />
          <Stat label="Visitors" value={sum(footfall.filter(f), (x) => x.count)} hint={`${periodSales.length} bills`} />
          <Stat label="New customers" value={customers.filter((c) => c.registeredOn >= from && c.registeredOn <= to).length} />
        </>}
        {finance && <>
          <Stat label="Net sales" value={rs(p.netSales)} />
          <Stat label="Total expenses" value={rs(p.operatingExpenses)} tone="bad" hint={books ? 'incl. approved payroll' : 'excl. payroll'} />
          <Stat label="Gross profit" value={rs(p.grossProfit)} tone="good" />
          {books && <Stat label="Net profit" value={rs(p.netProfit)} tone={p.netProfit < 0 ? 'bad' : 'good'} />}
        </>}
        {books && <>
          <Stat label="Cash received" value={rs(sum(flows.filter((x) => x.amount > 0), (x) => x.amount))} />
          <Stat label="Cash paid" value={rs(sum(flows.filter((x) => x.amount < 0), (x) => Math.abs(x.amount)))} />
        </>}
      </div>

      <h2 className="section">{t('Right now')}</h2>
      <div className="stats">
        {books && <Stat label="Cash in hand" value={rs(accounts.find((a) => a.id === 'cash')?.balance)} tone="gold" hint={`All accounts ${rs(sum(accounts, (a) => a.balance))}`} />}
        {selling && role !== 'salesperson' && <Stat label="Customers owe you" value={rs(sum(customers, (c) => Math.max(0, c.balance)))} />}
        {stockRole && <Stat label="You owe suppliers" value={rs(sum(suppliers, (s) => Math.max(0, s.balance)))} />}
        {books && <Stat label="Salary pending" value={rs(sum(payroll.filter((x) => ['approved', 'partial'].includes(x.status)), (x) => x.net - x.paid))} />}
        <Stat label="Items in stock" value={sum(variants, (v) => v.qty)} />
        <Stat label="Designs" value={new Set(variants.map((v) => v.productId)).size} />
        <Stat label="Low or out of stock" value={variants.filter((v) => v.qty <= v.minStock).length} tone="bad" />
        {selling && <>
          <Stat label="Total customers" value={customers.length} />
          <Stat label={clothing ? 'Pending alterations' : 'Pending jobs'} value={activeAlterations} />
          <Stat label={clothing ? 'Completed alterations' : 'Completed jobs'} value={alterations.filter((a) => ['Completed', 'Ready for Pickup', 'Delivered'].includes(a.status)).length} />
        </>}
        {finance && <Stat label="Total employees" value={employees.filter((e) => e.status === 'active').length} />}
      </div>

      <div className="grid two">
        {selling && <>
          <Chart title="Daily sales" kind="area" wide data={daily} />
          <Chart title="Weekly sales" kind="bar" data={weekly} />
          <Chart title="Monthly sales" kind="bar" data={monthly} />
          <Chart title="Annual sales" kind="bar" data={annual} />
        </>}
        {books && <Chart title="Profit and loss" kind="bar" data={[{ name: 'Net sales', value: p.netSales }, { name: 'Goods cost', value: p.cogs }, { name: 'Expenses', value: p.operatingExpenses }, { name: 'Net profit', value: p.netProfit }]} />}
        {selling && <>
          <Chart title="Best-selling products" kind="hbar" money={false} data={top(group(lines, (l) => l.name, (l) => l.qty))} />
          <Chart title="Best-selling designs" kind="hbar" money={false} data={top(group(lines, (l) => l.designNumber, (l) => l.qty))} />
          <Chart title="Category-wise sales" kind="pie" data={top(group(lines, (l) => l.category, (l) => l.revenue))} />
          {(finance || role === 'cashier') && <Chart title="Payment methods" kind="pie" data={group(payments.filter((x) => f(x) && x.direction === 'in'), (x) => x.method, (x) => x.amount)} />}
        </>}
        {stockRole && <Chart title="Inventory movements" kind="bar" money={false} data={group(movements.filter(f), (m) => String(m.type).replace('_', ' '), (m) => Math.abs(m.delta))} />}
        {finance && <Chart title="Expense distribution" kind="pie" data={group(expenses.filter((e) => f(e) && e.status === 'posted'), (e) => e.category, (e) => e.amount)} />}
      </div>
    </>
  );
}
