import { useState } from 'react';
import { money, pkDate, sum } from '../../shared/domain';
import { Badge, col, FormModal, PageHead, Stat, Table, Tabs, type Option } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { dmy, rs, stamp } from '../lib/format';

type Tab = 'Financial position' | 'Transactions' | 'Cash closing';

function Position({ title, lines }: { title: string; lines: [string, number][] }) {
  return (
    <section className="card"><h2>{title}</h2><dl className="totals">
      {lines.map(([l, v]) => <div className="line" key={l}><dt>{l}</dt><dd>{rs(v)}</dd></div>)}
      <dt className="grand">Total</dt><dd className="grand">{rs(sum(lines, (x) => x[1]))}</dd>
    </dl></section>
  );
}

export default function Accounts() {
  const { can } = useAuth();
  const accounts = useRows('accounts');
  const txs = useRows('financial_transactions');
  const closings = useRows('cash_closings');
  const balances = useRows('balances');
  const customers = useRows('customers');
  const suppliers = useRows('suppliers');
  const payroll = useRows('payroll');
  const comp = useRows('compensation');
  const variants = useRows('product_variants');
  const costs = useRows('variant_costs');
  const [tab, setTab] = useState<Tab>('Financial position');
  const [form, setForm] = useState<'move' | 'transfer' | 'close' | null>(null);
  const [reversing, setReversing] = useState<Row | null>(null);
  const [account, setAccount] = useState('');

  const options: Option[] = accounts.rows.map((a) => [a.id, `${a.name} (${rs(a.balance)})`]);
  const has: [string, number][] = [
    ['Cash, bank and wallets', sum(accounts.rows, (a) => a.balance)],
    ['Customers owe you', sum(customers.rows, (c) => Math.max(0, c.balance))],
    ['Stock at cost', sum(variants.rows, (v) => Math.max(0, v.qty) * (costs.rows.find((c) => c.id === v.id)?.cost ?? 0))],
    ['Salary advances to recover', sum(comp.rows, (c) => c.advanceOutstanding)],
    ['Advances with suppliers', sum(suppliers.rows, (s) => Math.max(0, -s.balance))],
  ];
  const owes: [string, number][] = [
    ['You owe suppliers', sum(suppliers.rows, (s) => Math.max(0, s.balance))],
    ['Salary approved, unpaid', sum(payroll.rows.filter((p) => ['approved', 'partial'].includes(p.status)), (p) => p.net - p.paid)],
    ['Customer store credit', sum(customers.rows, (c) => c.storeCredit)],
    ['Customer advances', sum(customers.rows, (c) => Math.max(0, -c.balance))],
    ['Loans and other liabilities', balances.rows.find((b) => b.id === 'liabilities')?.amount ?? 0],
  ];
  const capital = balances.rows.find((b) => b.id === 'capital')?.amount ?? 0;

  return (
    <>
      <PageHead title="Cash & Accounts">
        {can('closeCash') && <button className="btn ghost" onClick={() => setForm('close')}>Close cash drawer</button>}
        {can('transfer') && <button className="btn ghost" onClick={() => setForm('transfer')}>Deposit / withdraw</button>}
        {can('cashMovement') && <button className="btn" onClick={() => setForm('move')}>Capital & other entries</button>}
      </PageHead>
      <div className="stats">{accounts.rows.map((a) => <Stat key={a.id} label={a.name} value={rs(a.balance)} tone={a.balance < 0 ? 'bad' : 'gold'} />)}</div>
      <Tabs<Tab> tabs={['Financial position', 'Transactions', 'Cash closing']} value={tab} onChange={setTab} />
      {tab === 'Financial position' && <div className="grid two">
        <Position title="What the business has" lines={has} />
        <Position title="What the business owes" lines={owes} />
        <section className="card wide"><h2>Net position</h2><p className="big">{rs(money(sum(has, (x) => x[1]) - sum(owes, (x) => x[1])))}</p><p className="muted">Owner capital recorded (opening balances and investments minus withdrawals): {rs(capital)}. The difference reflects accumulated profit or loss and any stock entered without a matching capital entry.</p></section>
      </div>}
      {tab === 'Transactions' && <Table title="Cash and bank ledger" rows={txs.rows.filter((t) => !account || t.accountId === account)} loading={txs.loading} error={txs.error}
        toolbar={<select aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)}><option value="">All accounts</option>{accounts.rows.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
        columns={[
          col('When', 'createdAt', stamp), col('ID', 'id', (v) => String(v).slice(0, 8)), col('Account', 'accountName'), col('Type', 'type', (v) => <Badge value={v} />), col('Description', 'description'), col('Method', 'method'),
          col('Amount', 'amount', (v) => <span className={v < 0 ? 'bad' : 'good'}>{rs(v)}</span>, true), col('Balance', 'balanceAfter', rs, true), col('By', 'createdByName'),
          { head: '', cell: (t) => can('reverseTransaction') && ['manual', 'transfer'].includes(t.refType) && !t.reversed && !t.reversalOf ? <button className="link" onClick={() => setReversing(t)}>Reverse</button> : t.reversed ? <Badge value="reversed" /> : null },
        ]} />}
      {tab === 'Cash closing' && <Table title="Cash closing" rows={closings.rows} columns={[col('Date', 'date', dmy), col('Opening', 'opening', rs, true), col('Received', 'received', rs, true), col('Paid out', 'paidOut', rs, true), col('Expected', 'expected', rs, true), col('Counted', 'counted', rs, true), col('Difference', 'difference', rs, true), col('Note', 'note'), col('By', 'createdByName')]} />}

      {form === 'move' && <FormModal title="Capital and other entries" onClose={() => setForm(null)} initial={{ type: 'opening_balance', accountId: 'cash' }}
        fields={[{ name: 'type', label: 'Type', type: 'select', required: true, options: [['opening_balance', 'Opening balance'], ['owner_investment', 'Owner investment'], ['owner_withdrawal', 'Owner cash withdrawal'], ['loan_received', 'Loan / liability received'], ['loan_repaid', 'Loan repaid'], ['other_income', 'Other income']] },
          { name: 'accountId', label: 'Account', type: 'select', required: true, options }, { name: 'amount', label: 'Amount', type: 'number', required: true }, { name: 'description', label: 'Description', required: true }]}
        submit={(v, rid) => api('cashMovement', v, rid)} />}
      {form === 'transfer' && <FormModal title="Move money between accounts" onClose={() => setForm(null)} initial={{ from: 'cash', to: 'bank' }}
        fields={[{ name: 'from', label: 'From', type: 'select', required: true, options }, { name: 'to', label: 'To', type: 'select', required: true, options }, { name: 'amount', label: 'Amount', type: 'number', required: true }, { name: 'description', label: 'Description' }]}
        submit={(v, rid) => api('transfer', v, rid)} />}
      {form === 'close' && <FormModal title={`Cash closing ${dmy(pkDate())}`} onClose={() => setForm(null)}
        fields={[{ name: 'counted', label: 'Cash counted in drawer', type: 'number', required: true }, { name: 'note', label: 'Explanation of any difference' }]} submit={(v, rid) => api('closeCash', v, rid)}>
        {() => <p className="muted">Expected: {rs(accounts.rows.find((a) => a.id === 'cash')?.balance)}</p>}
      </FormModal>}
      {reversing && <FormModal title="Reverse transaction" submitLabel="Reverse" onClose={() => setReversing(null)} fields={[{ name: 'reason', label: 'Reason', required: true, full: true }]} submit={(v, rid) => api('reverseTransaction', { id: reversing.id, ...v }, rid)} />}
    </>
  );
}
