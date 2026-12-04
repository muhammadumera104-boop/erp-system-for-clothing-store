import { Plus } from 'lucide-react';
import { useState } from 'react';
import { sum } from '../../shared/domain';
import { col, FormModal, Modal, PageHead, Stat, Table, type Field } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { dmy, rs } from '../lib/format';
import { methodField } from './Customers';

const FIELDS: Field[] = [{ name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone' }, { name: 'email', label: 'Email' }, { name: 'address', label: 'Address' }, { name: 'notes', label: 'Notes', type: 'textarea' }];

function Detail({ supplier, onClose }: { supplier: Row; onClose: () => void }) {
  const { can } = useAuth();
  const ledger = useRows('ledger_entries', [['partyId', '==', supplier.id], ['partyType', '==', 'supplier']]);
  const purchases = useRows('purchases', [['supplierId', '==', supplier.id]]);
  const [pay, setPay] = useState(false);
  return (
    <Modal title={`${supplier.name} · ${supplier.code}`} onClose={onClose} wide>
      <div className="stats">
        <Stat label="You owe" value={rs(supplier.balance)} tone={supplier.balance > 0 ? 'bad' : undefined} />
        <Stat label="Purchases" value={purchases.rows.length} /><Stat label="Purchase value" value={rs(sum(purchases.rows, (p) => p.total))} />
        <Stat label="Returned to supplier" value={rs(sum(purchases.rows, (p) => p.returnedValue))} />
      </div>
      {can('paySupplier') && supplier.balance > 0 && <button className="btn" onClick={() => setPay(true)}>Pay supplier</button>}
      <h3>Ledger</h3>
      <Table title={`Ledger ${supplier.name}`} rows={ledger.rows} error={ledger.error} columns={[col('Date', 'date', dmy), col('Description', 'description'), col('Purchased', 'debit', rs, true), col('Paid / returned', 'credit', rs, true), col('You owe', 'balanceAfter', rs, true)]} />
      {pay && <FormModal title="Pay supplier" onClose={() => setPay(false)} initial={{ method: 'cash', amount: supplier.balance }}
        fields={[{ name: 'amount', label: 'Amount', type: 'number', required: true }, methodField, { name: 'reference', label: 'Reference', full: true }]}
        submit={(v, rid) => api('paySupplier', { ...v, supplierId: supplier.id }, rid)} />}
    </Modal>
  );
}

export default function Suppliers() {
  const { can } = useAuth();
  const suppliers = useRows('suppliers');
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const current = suppliers.rows.find((s) => s.id === selected);
  return (
    <>
      <PageHead title="Suppliers">{can('saveSupplier') && <button className="btn" onClick={() => setEditing('new')}><Plus size={15} /> Add supplier</button>}</PageHead>
      <div className="stats"><Stat label="Suppliers" value={suppliers.rows.length} /><Stat label="You owe suppliers" value={rs(sum(suppliers.rows, (s) => Math.max(0, s.balance)))} tone="bad" /></div>
      <Table title="Suppliers" rows={suppliers.rows} loading={suppliers.loading} error={suppliers.error} onRow={(s) => setSelected(s.id)} columns={[
        col('ID', 'code'), col('Name', 'name'), col('Phone', 'phone'), col('Address', 'address'), col('You owe', 'balance', rs, true),
        { head: 'Actions', cell: (s) => <span className="row-actions"><button className="link" onClick={() => setSelected(s.id)}>Ledger</button>{can('saveSupplier') && <button className="link" onClick={() => setEditing(s)}>Edit</button>}</span> },
      ]} />
      {current && <Detail supplier={current} onClose={() => setSelected('')} />}
      {editing && <FormModal title={editing === 'new' ? 'Add supplier' : 'Edit supplier'} fields={FIELDS} initial={editing === 'new' ? {} : editing} onClose={() => setEditing(null)}
        submit={(v, rid) => api('saveSupplier', { ...v, id: editing === 'new' ? undefined : editing.id }, rid)} />}
    </>
  );
}
