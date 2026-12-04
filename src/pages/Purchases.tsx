import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { pkDate, sum } from '../../shared/domain';
import { Badge, col, FormModal, Modal, PageHead, Stat, Table, useRun } from '../components/ui';
import { VariantPicker } from '../components/VariantPicker';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { dmy, rs } from '../lib/format';
import { methodField } from './Customers';

export default function Purchases() {
  const { can } = useAuth();
  const purchases = useRows('purchases');
  const suppliers = useRows('suppliers');
  const variants = useRows('product_variants');
  const costs = useRows('variant_costs');
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState('');
  const [returning, setReturning] = useState<Record<string, any> | null>(null);
  const [run, busy] = useRun();
  const current = purchases.rows.find((p) => p.id === selected);
  return (
    <>
      <PageHead title="Purchases">{can('createPurchase') && <button className="btn" onClick={() => setCreating(true)}><Plus size={15} /> New purchase</button>}</PageHead>
      <div className="stats">
        <Stat label="Purchase value" value={rs(sum(purchases.rows.filter((p) => p.status === 'received'), (p) => p.total - p.returnedValue))} />
        <Stat label="Open purchase orders" value={purchases.rows.filter((p) => p.status === 'ordered').length} tone="gold" />
        <Stat label="You owe suppliers" value={rs(sum(suppliers.rows, (s) => Math.max(0, s.balance)))} tone="bad" />
      </div>
      <Table title="Purchases" rows={purchases.rows} loading={purchases.loading} error={purchases.error} onRow={(p) => setSelected(p.id)} columns={[
        col('Purchase', 'purchaseNo'), col('Date', 'date', dmy), col('Supplier', 'supplierName'), col('Their invoice', 'supplierInvoice'), col('Total', 'total', rs, true), col('Paid on order', 'paid', rs, true), col('Returned', 'returnedValue', rs, true),
        col('Status', 'status', (v) => <Badge value={v} />),
        { head: 'Actions', cell: (p) => <span className="row-actions"><button className="link" onClick={() => setSelected(p.id)}>Open</button>{p.status === 'ordered' && can('receivePurchase') && <button className="btn sm" disabled={busy} onClick={() => run(() => api('receivePurchase', { id: p.id }), 'Stock received')}>Receive</button>}</span> },
      ]} />
      <p className="muted">Remaining payables are tracked per supplier on the Suppliers page.</p>
      {current && <Modal title={current.purchaseNo} onClose={() => setSelected('')} wide>
        <p className="muted">{current.supplierName} · {dmy(current.date)} · {current.notes}</p>
        <Table<Row> search={false} rows={current.items.map((i: Record<string, any>) => ({ ...i, id: i.variantId }))} columns={[
          col('Product', 'name'), col('Design', 'designNumber'), col('Color', 'color'), col('Size', 'size'), col('Qty', 'qty', String, true), col('Unit cost', 'unitCost', rs, true), col('Returned', 'returnedQty', String, true),
          { head: '', cell: (i) => current.status === 'received' && i.returnedQty < i.qty && can('supplierReturn') ? <button className="link" onClick={() => setReturning(i)}>Return to supplier</button> : null },
        ]} />
      </Modal>}
      {returning && current && <FormModal title={`Return ${returning.name}`} onClose={() => setReturning(null)}
        fields={[{ name: 'qty', label: 'Quantity', type: 'number', required: true, min: 1, step: 1 }, { name: 'reason', label: 'Reason', required: true }]}
        submit={(v, rid) => api('supplierReturn', { ...v, purchaseId: current.id, variantId: returning.variantId }, rid)} />}
      {creating && <FormModal wide title="New purchase" onClose={() => setCreating(false)} initial={{ purchaseDate: pkDate(), method: 'cash', receive: true, items: [], paid: '' }}
        fields={[
          { name: 'supplierId', label: 'Supplier', type: 'select', required: true, options: suppliers.rows.map((s) => [s.id, s.name]), hint: suppliers.rows.length ? undefined : 'Add a supplier first' },
          { name: 'supplierInvoice', label: 'Supplier invoice number' }, { name: 'purchaseDate', label: 'Purchase date', type: 'date', required: true },
          { name: 'paid', label: 'Amount paid now', type: 'number' }, methodField, { name: 'receive', label: 'Stock received now (otherwise save as order)', type: 'checkbox' }, { name: 'notes', label: 'Notes', type: 'textarea' },
        ]}
        submit={async (v, rid) => {
          if (!v.items.length) throw new Error('Add at least one item');
          await api('createPurchase', { ...v, paid: v.paid || 0, items: v.items.map((i: Row) => ({ variantId: i.variantId, qty: i.qty, unitCost: i.unitCost })) }, rid);
        }}>
        {(values, set) => {
          const items: Record<string, any>[] = values.items;
          const patch = (i: number, p: object) => set('items', items.map((x, j) => (j === i ? { ...x, ...p } : x)));
          return (
            <fieldset className="variants"><legend>Items</legend>
              <VariantPicker variants={variants.rows} onPick={(v) => { if (!items.some((i) => i.variantId === v.id)) set('items', [...items, { variantId: v.id, label: `${v.productName} ${v.color} ${v.size} (${v.designNumber})`, qty: 1, unitCost: costs.rows.find((c) => c.id === v.id)?.cost ?? 0 }]); }} />
              <table><tbody>{items.map((i, n) => (
                <tr key={i.variantId}><td>{i.label}</td>
                  <td><input className="mini" type="number" min={1} aria-label="Quantity" value={i.qty} onChange={(e) => patch(n, { qty: Number(e.target.value) })} /></td>
                  <td><input className="mini" type="number" min={0} aria-label="Unit cost" value={i.unitCost} onChange={(e) => patch(n, { unitCost: Number(e.target.value) })} /></td>
                  <td className="num">{rs(i.qty * i.unitCost)}</td>
                  <td><button type="button" className="icon" aria-label="Remove" onClick={() => set('items', items.filter((_, j) => j !== n))}><Trash2 size={14} /></button></td></tr>
              ))}</tbody></table>
              <p className="num"><b>Total {rs(sum(items, (i) => i.qty * i.unitCost))}</b></p>
            </fieldset>
          );
        }}
      </FormModal>}
    </>
  );
}
