import { sendPasswordResetEmail } from 'firebase/auth';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { PAYMENT_METHODS, sum } from '../../shared/domain';
import { Badge, col, FormModal, Modal, PageHead, Stat, Table, Tabs, type Field } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { auth } from '../lib/firebase';
import { dmy, rs } from '../lib/format';
import { pkDate } from '../../shared/domain';
import { Invoice } from './Pos';

const FIELDS: Field[] = [
  { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone', required: true }, { name: 'whatsapp', label: 'WhatsApp' }, { name: 'email', label: 'Email', type: 'email' },
  { name: 'discountPercent', label: 'Customer discount %', type: 'number' }, { name: 'address', label: 'Address', full: true },
  { name: 'measurements', label: 'Measurement profile', type: 'textarea' }, { name: 'notes', label: 'Notes', type: 'textarea' },
];
export const methodField: Field = { name: 'method', label: 'Payment method', type: 'select', required: true, options: [...PAYMENT_METHODS] };
type Tab = 'Ledger' | 'Invoices' | 'Payments' | 'Returns' | 'Alterations';

function Detail({ customer, onClose }: { customer: Row; onClose: () => void }) {
  const { can, profile } = useAuth();
  const books = ['admin', 'manager', 'cashier', 'accountant'].includes(profile!.role);
  const w: [string, '==', string][] = [['customerId', '==', customer.id]];
  const sales = useRows(books ? 'sales' : null, w);
  const payments = useRows(books ? 'payments' : null, w);
  const returns = useRows(books ? 'returns' : null, w);
  const alterations = useRows('alterations', w);
  const ledger = useRows(books ? 'ledger_entries' : null, [['partyId', '==', customer.id], ['partyType', '==', 'customer']]);
  const [tab, setTab] = useState<Tab>(books ? 'Ledger' : 'Alterations');
  const [pay, setPay] = useState(false);
  const [invite, setInvite] = useState(false);
  const [invoice, setInvoice] = useState('');
  const [old, setOld] = useState(false);
  return (
    <Modal title={`${customer.name} · ${customer.code}`} onClose={onClose} wide>
      <p className="muted">{customer.phone} {customer.email} {customer.address} · registered {dmy(customer.registeredOn)} · {customer.uid ? 'has portal login' : 'no portal login'}</p>
      {customer.measurements && <p><b>Measurements:</b> {customer.measurements}</p>}
      {customer.notes && <p><b>Notes:</b> {customer.notes}</p>}
      <div className="stats">
        <Stat label="Total purchases" value={rs(customer.totalPurchases)} /><Stat label="Total paid" value={rs(customer.totalPaid)} />
        <Stat label="Outstanding" value={rs(customer.balance)} tone={customer.balance > 0 ? 'bad' : undefined} /><Stat label="Store credit" value={rs(customer.storeCredit)} />
        <Stat label="Loyalty points" value={customer.loyaltyPoints ?? 0} tone="gold" /><Stat label="Visits" value={customer.visits ?? 0} />
      </div>
      <div className="actions">
        {can('receivePayment') && customer.balance > 0 && <button className="btn" onClick={() => setPay(true)}>Receive payment</button>}
        {can('addKhataEntry') && <button className="btn ghost" onClick={() => setOld(true)}>Add old history</button>}
        {can('inviteCustomer') && !customer.uid && <button className="btn ghost" onClick={() => setInvite(true)}>Invite to customer portal</button>}
      </div>
      <Tabs<Tab> tabs={books ? ['Ledger', 'Invoices', 'Payments', 'Returns', 'Alterations'] : ['Alterations']} value={tab} onChange={setTab} />
      {tab === 'Ledger' && <Table title={`Ledger ${customer.name}`} rows={ledger.rows} error={ledger.error} columns={[col('Date', 'date', dmy), col('Description', 'description'), col('Debit', 'debit', rs, true), col('Credit', 'credit', rs, true), col('Balance', 'balanceAfter', rs, true)]} />}
      {tab === 'Invoices' && <Table title="Invoices" rows={sales.rows} error={sales.error} onRow={(r) => setInvoice(r.id)} columns={[col('Invoice', 'invoiceNo'), col('Date', 'date', dmy), col('Total', 'total', rs, true), col('Paid', 'paid', rs, true), col('Balance', 'balance', rs, true), col('Status', 'status', (v) => <Badge value={v} />)]} />}
      {tab === 'Payments' && <Table rows={payments.rows} error={payments.error} columns={[col('Date', 'date', dmy), col('Direction', 'direction'), col('Method', 'method'), col('Amount', 'amount', rs, true), col('For', 'sourceNo')]} />}
      {tab === 'Returns' && <Table rows={returns.rows} error={returns.error} columns={[col('Return', 'returnNo'), col('Date', 'date', dmy), col('Invoice', 'invoiceNo'), col('Value', 'value', rs, true), col('Reason', 'reason')]} />}
      {tab === 'Alterations' && <Table rows={alterations.rows} error={alterations.error} columns={[col('Job', 'alterationNo'), col('Type', 'alterationType'), col('Expected', 'expectedDate', dmy), col('Charges', 'charges', rs, true), col('Status', 'status', (v) => <Badge value={v} />)]} />}
      {pay && <FormModal title="Receive payment" onClose={() => setPay(false)} initial={{ method: 'cash', amount: customer.balance }}
        fields={[{ name: 'amount', label: 'Amount', type: 'number', required: true }, methodField, { name: 'saleId', label: 'Apply to invoice', type: 'select', options: sales.rows.filter((s) => s.balance > 0).map((s) => [s.id, `${s.invoiceNo} (${rs(s.balance)})`]), hint: 'Empty = oldest first' }, { name: 'reference', label: 'Reference' }]}
        submit={(v, rid) => api('receivePayment', { ...v, saleId: v.saleId || undefined, customerId: customer.id }, rid)} />}
      {old && <FormModal title="Add old history" onClose={() => setOld(false)} initial={{ type: 'purchase', date: pkDate() }}
        fields={[{ name: 'type', label: 'Type', type: 'select', required: true, options: [['purchase', 'Old purchase (customer owes)'], ['payment', 'Old payment (customer paid)']] }, { name: 'date', label: 'Date', type: 'date', required: true }, { name: 'amount', label: 'Amount', type: 'number', required: true }, { name: 'description', label: 'Details', required: true, hint: 'Stock and cash are not changed' }]}
        submit={(v, rid) => api('addKhataEntry', { ...v, customerId: customer.id }, rid)} />}
      {invite && <FormModal title="Invite customer" submitLabel="Send invitation" success="Invitation email sent" onClose={() => setInvite(false)} initial={{ email: customer.email }}
        fields={[{ name: 'email', label: 'Email', type: 'email', required: true, full: true }]}
        submit={async (v, rid) => { await api('inviteCustomer', { customerId: customer.id, email: v.email }, rid); await sendPasswordResetEmail(auth, v.email); }} />}
      {invoice && <Invoice saleId={invoice} onClose={() => setInvoice('')} />}
    </Modal>
  );
}

export default function Customers() {
  const { can } = useAuth();
  const customers = useRows('customers');
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const current = customers.rows.find((c) => c.id === selected);
  return (
    <>
      <PageHead title="Customers">{can('saveCustomer') && <button className="btn" onClick={() => setEditing('new')}><Plus size={15} /> Add customer</button>}</PageHead>
      <div className="stats">
        <Stat label="Customers" value={customers.rows.length} /><Stat label="Repeat customers" value={customers.rows.filter((c) => (c.visits ?? 0) > 1).length} />
        <Stat label="Customers owe you" value={rs(sum(customers.rows, (c) => Math.max(0, c.balance)))} tone="gold" />
        <Stat label="Store credit issued" value={rs(sum(customers.rows, (c) => c.storeCredit))} />
      </div>
      <Table title="Customers" rows={customers.rows} loading={customers.loading} error={customers.error} onRow={(c) => setSelected(c.id)} columns={[
        col('ID', 'code'), col('Name', 'name'), col('Phone', 'phone'), col('Purchases', 'totalPurchases', rs, true), col('Paid', 'totalPaid', rs, true), col('Balance', 'balance', rs, true), col('Visits', 'visits', (v) => v ?? 0, true),
        { head: 'Actions', cell: (c) => <span className="row-actions"><button className="link" onClick={() => setSelected(c.id)}>Open</button>{can('saveCustomer') && <button className="link" onClick={() => setEditing(c)}>Edit</button>}</span> },
      ]} />
      {current && <Detail customer={current} onClose={() => setSelected('')} />}
      {editing && <FormModal title={editing === 'new' ? 'Add customer' : 'Edit customer'} fields={FIELDS} initial={editing === 'new' ? {} : editing} onClose={() => setEditing(null)}
        submit={(v, rid) => api('saveCustomer', { ...v, id: editing === 'new' ? undefined : editing.id, discountPercent: v.discountPercent || 0 }, rid)} />}
    </>
  );
}
