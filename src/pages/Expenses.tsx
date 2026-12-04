import { Paperclip, Plus } from 'lucide-react';
import { useState } from 'react';
import { pkDate, range, sum } from '../../shared/domain';
import { Badge, col, FormModal, PageHead, Stat, Table } from '../components/ui';
import { api, upload } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { uploadsEnabled } from '../lib/firebase';
import { dmy, rs } from '../lib/format';
import { methodField } from './Customers';

export default function Expenses() {
  const { can, settings } = useAuth();
  const expenses = useRows('expenses');
  const [adding, setAdding] = useState(false);
  const [reversing, setReversing] = useState<Row | null>(null);
  const [category, setCategory] = useState('');
  const posted = expenses.rows.filter((e) => e.status === 'posted');
  const total = (key: 'today' | 'week' | 'month' | 'year') => { const [from, to] = range(key); return rs(sum(posted.filter((e) => e.date >= from && e.date <= to), (e) => e.amount)); };
  return (
    <>
      <PageHead title="Expenses">{can('addExpense') && <button className="btn" onClick={() => setAdding(true)}><Plus size={15} /> Add expense</button>}</PageHead>
      <div className="stats"><Stat label="Today" value={total('today')} /><Stat label="This week" value={total('week')} /><Stat label="This month" value={total('month')} tone="gold" /><Stat label="This year" value={total('year')} /></div>
      <Table title="Expenses" rows={expenses.rows.filter((e) => !category || e.category === category)} loading={expenses.loading} error={expenses.error}
        toolbar={<select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{settings.expenseCategories.map((c) => <option key={c}>{c}</option>)}</select>}
        columns={[
          col('ID', 'expenseNo'), col('Date', 'date', dmy), col('Name', 'name'), col('Category', 'category'), col('Amount', 'amount', rs, true), col('Method', 'method'), col('Paid to', 'paidTo'), col('Description', 'description'), col('Created by', 'createdByName'),
          col('Status', 'status', (v) => <Badge value={v} />),
          { head: '', cell: (e) => <span className="row-actions">
            {e.receiptUrl && <a className="icon" title="Receipt" href={e.receiptUrl} target="_blank" rel="noreferrer"><Paperclip size={15} /></a>}
            {can('reverseExpense') && e.status === 'posted' && <button className="link" onClick={() => setReversing(e)}>Reverse</button>}
          </span> },
        ]} />
      {adding && <FormModal title="Add expense" onClose={() => setAdding(false)} initial={{ date: pkDate(), method: 'cash' }}
        fields={[
          { name: 'name', label: 'Expense name', required: true }, { name: 'category', label: 'Category', type: 'select', required: true, options: settings.expenseCategories, hint: 'Salaries paid through payroll are counted automatically' },
          { name: 'amount', label: 'Amount', type: 'number', required: true }, { name: 'date', label: 'Date', type: 'date', required: true }, methodField, { name: 'paidTo', label: 'Paid to' },
          ...(uploadsEnabled ? [{ name: 'receipt', label: 'Receipt', type: 'file' as const, accept: 'image/*,application/pdf', full: true }] : []), { name: 'description', label: 'Description', type: 'textarea' },
        ]}
        submit={async (v, rid) => { const receiptUrl = v.receipt ? await upload('receipts', v.receipt) : ''; await api('addExpense', { ...v, receipt: undefined, receiptUrl }, rid); }} />}
      {reversing && <FormModal title={`Reverse ${reversing.expenseNo}`} submitLabel="Reverse" onClose={() => setReversing(null)}
        fields={[{ name: 'reason', label: 'Reason', required: true, full: true }]} submit={(v, rid) => api('reverseExpense', { ...v, id: reversing.id }, rid)} />}
    </>
  );
}
