import { Footprints, MessageCircle, Minus, Plus, Printer, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { invoiceTotals, money, PAYMENT_METHODS } from '../../shared/domain';
import { Card, FormModal, Modal, PageHead, useRun } from '../components/ui';
import { VariantPicker } from '../components/VariantPicker';
import { api, newRequestId } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDoc, useRows, type Row } from '../lib/data';
import { invoiceSlip, slipPdf } from '../lib/export';
import { rs, waLink } from '../lib/format';
import { useT } from '../lib/i18n';

export function Invoice({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const { settings } = useAuth();
  const { data: sale } = useDoc(`sales/${saleId}`);
  const [run] = useRun();
  if (!sale) return null;
  const message = `${settings.shopName}\nInvoice ${sale.invoiceNo}\n${sale.items.map((i: Row) => `${i.qty} x ${i.name} = ${rs(i.qty * i.unitPrice - i.discount)}`).join('\n')}\nTotal: ${rs(sale.total)}\nPaid: ${rs(sale.paid)}\nBalance: ${rs(sale.balance)}`;
  return (
    <Modal title={`Invoice ${sale.invoiceNo}`} onClose={onClose}>
      <div className="receipt print-area">
        <h3>{settings.shopName}</h3>
        <p>{settings.address} {settings.phone}</p>
        <p>{sale.invoiceNo} · {sale.date} · {sale.customerName}</p>
        <table><tbody>{sale.items.map((i: Row) => (
          <tr key={i.variantId}><td>{i.name}<small>{i.designNumber} {i.color} {i.size}</small></td><td className="num">{i.qty} × {i.unitPrice}</td><td className="num">{rs(i.qty * i.unitPrice - i.discount)}</td></tr>
        ))}</tbody></table>
        <dl>
          <dt>Subtotal</dt><dd>{rs(sale.gross)}</dd><dt>Discount</dt><dd>{rs(sale.discount)}</dd>
          {sale.tax > 0 && <><dt>Tax</dt><dd>{rs(sale.tax)}</dd></>}
          <dt><b>Total</b></dt><dd><b>{rs(sale.total)}</b></dd><dt>Paid</dt><dd>{rs(sale.paid)}</dd><dt>Balance</dt><dd>{rs(sale.balance)}</dd>
        </dl>
        <p>{settings.invoiceFooter}</p>
      </div>
      <div className="form-actions">
        <button className="btn ghost" onClick={() => window.print()}><Printer size={15} /> Print</button>
        <button className="btn ghost" onClick={() => run(() => slipPdf(invoiceSlip(sale, settings)))}>Download PDF</button>
        <a className="btn" href={waLink(sale.customerPhone, message)} target="_blank" rel="noreferrer"><MessageCircle size={15} /> WhatsApp</a>
      </div>
    </Modal>
  );
}

interface Line { v: Row; qty: number; discount: number }
interface Pay { method: string; amount: string; reference: string }

export default function Pos() {
  const { settings, profile, can } = useAuth();
  const t = useT();
  const variants = useRows('product_variants');
  const customers = useRows(can('saveCustomer') ? 'customers' : null);
  const [cart, setCart] = useState<Line[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [walkIn, setWalkIn] = useState({ name: '', phone: '' });
  const [discount, setDiscount] = useState('');
  const [wholesale, setWholesale] = useState(false);
  const [credit, setCredit] = useState('');
  const [points, setPoints] = useState('');
  const [payments, setPayments] = useState<Pay[]>([{ method: 'cash', amount: '', reference: '' }]);
  const [requestId, setRequestId] = useState<string>(newRequestId);
  const [done, setDone] = useState('');
  const [addCustomer, setAddCustomer] = useState(false);
  const [run, busy] = useRun();

  const customer = customers.rows.find((c) => c.id === customerId);
  const price = (v: Row) => (wholesale && v.wholesalePrice > 0 ? v.wholesalePrice : v.sellingPrice);
  const autoDiscount = customer?.discountPercent ? money(cart.reduce((s, l) => s + price(l.v) * l.qty, 0) * customer.discountPercent / 100) : 0;
  const manual = discount === '' ? autoDiscount : Number(discount);
  const totals = invoiceTotals(cart.map((l) => ({ qty: l.qty, unitPrice: price(l.v), discount: l.discount })), manual + Number(points || 0) * settings.loyaltyValue, settings.taxPercent);
  const creditUsed = Math.min(Number(credit || 0), totals.total);
  const paid = money(payments.reduce((s, p) => s + Number(p.amount || 0), 0) + creditUsed);
  const due = money(totals.total - paid);

  const changed = () => setRequestId(newRequestId());
  const add = (v: Row) => {
    changed();
    setCart((c) => (c.some((l) => l.v.id === v.id) ? c.map((l) => (l.v.id === v.id ? { ...l, qty: l.qty + 1 } : l)) : [...c, { v, qty: 1, discount: 0 }]));
  };
  const patch = (id: string, p: Partial<Line>) => { changed(); setCart((c) => c.map((l) => (l.v.id === id ? { ...l, ...p } : l))); };
  const clear = () => { setCart([]); setCustomerId(''); setWalkIn({ name: '', phone: '' }); setDiscount(''); setCredit(''); setPoints(''); setPayments([{ method: 'cash', amount: '', reference: '' }]); changed(); };
  const complete = () => run(async () => {
    const r = await api('createSale', {
      customerId, customerName: walkIn.name, customerPhone: walkIn.phone, wholesale, discount: manual,
      items: cart.map((l) => ({ variantId: l.v.id, qty: l.qty, discount: l.discount })),
      payments: payments.filter((p) => Number(p.amount) > 0).map((p) => ({ ...p, amount: Number(p.amount) })),
      useStoreCredit: creditUsed, redeemPoints: Number(points || 0),
    }, requestId);
    clear();
    setDone(r.id);
  }, 'Sale completed');

  return (
    <>
      <PageHead title="POS / Billing">
        <button className="btn ghost" onClick={() => run(() => api('recordVisit'), 'Visitor counted')}><Footprints size={15} /> Count visitor</button>
        <button className="btn ghost" onClick={clear}>{t('New sale')}</button>
      </PageHead>
      <div className="pos">
        <Card>
          <VariantPicker variants={variants.rows} onPick={add} />
          {cart.length === 0 ? <p className="empty">{t('Cart is empty')}</p> : (
            <div className="scroll"><table>
              <thead><tr><th>{t('Product')}</th><th>{t('Quantity')}</th><th className="num">{t('Price')}</th><th>{t('Discount')}</th><th className="num">{t('Total')}</th><th /></tr></thead>
              <tbody>{cart.map((l) => (
                <tr key={l.v.id}>
                  <td>{l.v.productName}<small>{l.v.designNumber} · {l.v.color} {l.v.size} · {l.v.qty} in stock</small></td>
                  <td><span className="stepper">
                    <button aria-label="Less" onClick={() => patch(l.v.id, { qty: Math.max(1, l.qty - 1) })}><Minus size={13} /></button>
                    <input type="number" min={1} aria-label="Quantity" value={l.qty} onChange={(e) => patch(l.v.id, { qty: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} />
                    <button aria-label="More" onClick={() => patch(l.v.id, { qty: l.qty + 1 })}><Plus size={13} /></button>
                  </span></td>
                  <td className="num">{rs(price(l.v))}</td>
                  <td><input className="mini" type="number" min={0} aria-label="Line discount" value={l.discount || ''} onChange={(e) => patch(l.v.id, { discount: Number(e.target.value) })} /></td>
                  <td className="num">{rs(price(l.v) * l.qty - l.discount)}</td>
                  <td><button className="icon" aria-label="Remove" onClick={() => { changed(); setCart(cart.filter((x) => x.v.id !== l.v.id)); }}><Trash2 size={15} /></button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
        <Card>
          <div className="form" onChange={changed}>
            <label className="field full"><span>{t('Customer')}</span>
              <select value={customerId} onChange={(e) => { setCustomerId(e.target.value); setCredit(''); setPoints(''); }}>
                <option value="">{t('Walk-in Customer')}</option>
                {customers.rows.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}
              </select>
            </label>
            <button type="button" className="link full" onClick={() => setAddCustomer(true)}>+ Add new customer</button>
            {!customerId && <>
              <label className="field"><span>{t('Name')}</span><input value={walkIn.name} onChange={(e) => setWalkIn({ ...walkIn, name: e.target.value })} /></label>
              <label className="field"><span>{t('Phone')}</span><input value={walkIn.phone} onChange={(e) => setWalkIn({ ...walkIn, phone: e.target.value })} /></label>
            </>}
            {customer && <p className="full muted">Owes {rs(customer.balance)} · Store credit {rs(customer.storeCredit)} · {customer.loyaltyPoints ?? 0} points</p>}
            <label className="field check"><input type="checkbox" checked={wholesale} onChange={(e) => setWholesale(e.target.checked)} /><span>Wholesale prices</span></label>
            <label className="field"><span>Invoice {t('Discount')}</span><input type="number" min={0} placeholder={String(autoDiscount)} value={discount} onChange={(e) => setDiscount(e.target.value)} />
              {profile!.role !== 'admin' && profile!.role !== 'manager' && <small>Up to {settings.maxStaffDiscountPercent}%</small>}</label>
            {customer && customer.storeCredit > 0 && profile!.role !== 'salesperson' && <label className="field"><span>Use store credit</span><input type="number" min={0} max={customer.storeCredit} value={credit} onChange={(e) => setCredit(e.target.value)} /></label>}
            {customer && customer.loyaltyPoints > 0 && <label className="field"><span>Redeem points</span><input type="number" min={0} max={customer.loyaltyPoints} value={points} onChange={(e) => setPoints(e.target.value)} /></label>}
            {payments.map((p, i) => {
              const set = (x: Partial<Pay>) => { changed(); setPayments(payments.map((y, j) => (j === i ? { ...y, ...x } : y))); };
              return (
                <div className="pay-row full" key={i}>
                  <select aria-label={t('Payment method')} value={p.method} onChange={(e) => set({ method: e.target.value })}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select>
                  <input type="number" min={0} placeholder="Amount received" aria-label="Amount received" value={p.amount} onChange={(e) => set({ amount: e.target.value })} />
                  <input placeholder="Reference" aria-label="Reference" value={p.reference} onChange={(e) => set({ reference: e.target.value })} />
                </div>
              );
            })}
            <button type="button" className="link" onClick={() => setPayments([...payments, { method: 'bank', amount: '', reference: '' }])}>+ Split payment</button>
            <button type="button" className="link end" onClick={() => { changed(); setPayments([{ ...payments[0], amount: String(money(totals.total - creditUsed)) }]); }}>Full amount</button>
          </div>
          <dl className="totals">
            <dt>Subtotal</dt><dd>{rs(totals.gross)}</dd>
            <dt>{t('Discount')}</dt><dd>− {rs(totals.discount)}</dd>
            {settings.taxPercent > 0 && <><dt>Tax {settings.taxPercent}%</dt><dd>{rs(totals.tax)}</dd></>}
            <dt className="grand">{t('Total')}</dt><dd className="grand">{rs(totals.total)}</dd>
            <dt>{t('Paid')}</dt><dd>{rs(paid)}</dd>
            <dt>{due < 0 ? 'Change to return' : t('Balance')}</dt><dd className={due > 0 ? 'bad' : ''}>{rs(Math.abs(due))}</dd>
          </dl>
          {due < 0 && <p className="muted">Enter only the amount you keep, then give the change.</p>}
          <button className="btn gold block" disabled={!cart.length || busy || due < 0 || (due > 0 && !customerId)} onClick={complete}>{busy ? '…' : t('Complete sale')}</button>
          {due > 0 && !customerId && cart.length > 0 && <p className="muted">Walk-in sales must be paid in full.</p>}
        </Card>
      </div>
      {done && <Invoice saleId={done} onClose={() => setDone('')} />}
      {addCustomer && <FormModal title="New customer" onClose={() => setAddCustomer(false)} fields={[{ name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone', required: true }]}
        submit={async (v, rid) => { const r = await api('saveCustomer', v, rid); setCustomerId(r.id); }} />}
    </>
  );
}
