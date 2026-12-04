import { Plus, Printer } from 'lucide-react';
import { useState } from 'react';
import { PAYMENT_METHODS, sum } from '../../shared/domain';
import { Badge, col, FormModal, PageHead, Stat, Table, useRun } from '../components/ui';
import { VariantPicker } from '../components/VariantPicker';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { slipPdf } from '../lib/export';
import { dmy, rs } from '../lib/format';

export default function Returns() {
  const { can, settings } = useAuth();
  const returns = useRows('returns');
  const sales = useRows('sales');
  const variants = useRows('product_variants');
  const [open, setOpen] = useState(false);
  const [run] = useRun();
  const print = (r: Row) => run(() => slipPdf({
    title: r.type === 'exchange' ? 'Exchange Note' : 'Return Invoice', number: r.returnNo, shop: settings,
    meta: [['Date', dmy(r.date)], ['Original invoice', r.invoiceNo], ['Customer', r.customerName], ['Reason', r.reason]],
    head: ['Item', 'Qty', 'Condition', 'Value'], rows: r.items.map((i: Row) => [`${i.name} ${i.color} ${i.size}`, i.qty, i.condition, i.value]),
    totals: [['Return value', rs(r.value)], ['Adjusted against balance', rs(r.adjustedBalance)], ['Refunded', rs(r.refunded)], ['Store credit', rs(r.credited)], ['Used for exchange', rs(r.exchangeUsed)]],
  }));
  return (
    <>
      <PageHead title="Returns & Exchanges">{can('createReturn') && <button className="btn" onClick={() => setOpen(true)}><Plus size={15} /> New return / exchange</button>}</PageHead>
      <div className="stats">
        <Stat label="Returns" value={returns.rows.length} /><Stat label="Suits returned" value={sum(returns.rows.flatMap((r) => r.items as { qty: number }[]), (i) => i.qty)} />
        <Stat label="Return value" value={rs(sum(returns.rows, (r) => r.value))} /><Stat label="Refunded" value={rs(sum(returns.rows, (r) => r.refunded))} tone="bad" />
      </div>
      <Table title="Returns" rows={returns.rows} loading={returns.loading} error={returns.error} columns={[
        col('Return', 'returnNo'), col('Date', 'date', dmy), col('Invoice', 'invoiceNo'), col('Customer', 'customerName'), col('Type', 'type', (v) => <Badge value={v} />), col('Reason', 'reason'),
        col('Value', 'value', rs, true), col('Refunded', 'refunded', rs, true), col('Credit', 'credited', rs, true), col('New invoice', 'exchangeInvoiceNo'),
        { head: '', cell: (r) => <button className="icon" title="Return note" onClick={() => print(r)}><Printer size={15} /></button> },
      ]} />
      {open && <FormModal wide title="Return or exchange" submitLabel="Process" onClose={() => setOpen(false)} initial={{ settlement: 'refund', refundMethod: 'cash', lines: {}, exchange: [], extra: '' }}
        fields={[
          { name: 'saleId', label: 'Original invoice', type: 'select', required: true, full: true, options: sales.rows.filter((s) => s.status !== 'returned').map((s) => [s.id, `${s.invoiceNo} · ${s.customerName} · ${dmy(s.date)} · ${rs(s.total)}`]) },
          { name: 'reason', label: 'Reason', required: true }, { name: 'settlement', label: 'Money owed back as', type: 'select', required: true, options: [['refund', 'Refund'], ['credit', 'Store credit']] },
          { name: 'refundMethod', label: 'Refund / payment method', type: 'select', required: true, options: [...PAYMENT_METHODS] },
        ]}
        submit={async (v, rid) => {
          const items = Object.entries(v.lines as Record<string, { qty: number; condition: string }>).filter(([, l]) => l.qty > 0).map(([variantId, l]) => ({ variantId, qty: l.qty, condition: l.condition }));
          if (!items.length) throw new Error('Enter the quantity being returned');
          const exchange = v.exchange.length ? { items: v.exchange.map((e: Row) => ({ variantId: e.variantId, qty: e.qty })), payments: Number(v.extra) > 0 ? [{ method: v.refundMethod, amount: Number(v.extra) }] : [] } : undefined;
          await api('createReturn', { saleId: v.saleId, reason: v.reason, settlement: v.settlement, refundMethod: v.refundMethod, items, exchange }, rid);
        }}>
        {(v, set) => {
          const sale = sales.rows.find((s) => s.id === v.saleId);
          const picked: Record<string, any>[] = v.exchange;
          if (!sale) return <p className="muted">Choose an invoice to see its items.</p>;
          return (
            <>
              <fieldset className="variants"><legend>Inspect returned items</legend>
                <table><thead><tr><th>Item</th><th>Can return</th><th>Quantity</th><th>Condition</th></tr></thead><tbody>
                  {sale.items.map((i: Record<string, any>) => {
                    const line = v.lines[i.variantId] ?? { qty: 0, condition: 'good' };
                    const update = (p: object) => set('lines', { ...v.lines, [i.variantId]: { ...line, ...p } });
                    return <tr key={i.variantId}><td>{i.name} {i.color} {i.size}</td><td>{i.qty - i.returnedQty}</td>
                      <td><input className="mini" type="number" min={0} max={i.qty - i.returnedQty} aria-label="Return quantity" value={line.qty || ''} onChange={(e) => update({ qty: Number(e.target.value) })} /></td>
                      <td><select aria-label="Condition" value={line.condition} onChange={(e) => update({ condition: e.target.value })}><option value="good">Good — restock</option><option value="damaged">Damaged — do not restock</option></select></td></tr>;
                  })}
                </tbody></table>
              </fieldset>
              <fieldset className="variants"><legend>Exchange for (optional)</legend>
                <VariantPicker variants={variants.rows} onPick={(p) => { if (!picked.some((x) => x.variantId === p.id)) set('exchange', [...picked, { variantId: p.id, label: `${p.productName} ${p.color} ${p.size}`, price: sale.wholesale && p.wholesalePrice ? p.wholesalePrice : p.sellingPrice, qty: 1 }]); }} />
                {picked.map((p, n) => <p key={p.variantId}>{p.label} · {rs(p.price)} × <input className="mini" type="number" min={1} aria-label="Quantity" value={p.qty} onChange={(e) => set('exchange', picked.map((x, j) => (j === n ? { ...x, qty: Number(e.target.value) } : x)))} /> <button type="button" className="link" onClick={() => set('exchange', picked.filter((_, j) => j !== n))}>remove</button></p>)}
                {picked.length > 0 && <label className="field"><span>Extra amount collected (new items {rs(sum(picked as { qty: number; price: number }[], (p) => p.qty * p.price))})</span><input type="number" min={0} value={v.extra} onChange={(e) => set('extra', e.target.value)} /></label>}
              </fieldset>
              <p className="muted">The system first clears any unpaid balance on {sale.invoiceNo} ({rs(sale.balance)}), then refunds or credits the rest.</p>
            </>
          );
        }}
      </FormModal>}
    </>
  );
}
