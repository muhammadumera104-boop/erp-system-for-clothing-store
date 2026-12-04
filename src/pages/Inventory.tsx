import { Barcode, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { sum } from '../../shared/domain';
import { Badge, col, FormModal, Modal, PageHead, Stat, Table, Tabs, useRun } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { rs, stamp } from '../lib/format';

function Labels({ v, onClose }: { v: Row; onClose: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [art, setArt] = useState({ bar: '', qr: '' });
  const [copies, setCopies] = useState(6);
  const [run] = useRun();
  useEffect(() => {
    void run(async () => {
      const [{ default: JsBarcode }, QR] = await Promise.all([import('jsbarcode'), import('qrcode')]);
      JsBarcode(svg.current, v.barcode, { format: 'CODE128', height: 46, fontSize: 12, margin: 4 });
      const bar = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg.current!))}`;
      setArt({ bar, qr: await QR.toDataURL(v.barcode, { margin: 1, width: 120 }) });
    });
  }, [v.barcode]); // eslint-disable-line
  return (
    <Modal title="Barcode and QR labels" onClose={onClose} wide>
      <label className="field"><span>Number of labels</span><input type="number" min={1} max={60} value={copies} onChange={(e) => setCopies(Math.min(60, Math.max(1, Number(e.target.value))))} /></label>
      <svg ref={svg} style={{ position: 'absolute', visibility: 'hidden' }} />
      <div className="labels print-area">{art.bar && Array.from({ length: copies }, (_, i) => (
        <div className="label" key={i}>
          <b>{v.productName}</b><span>{v.designNumber} · {v.color} {v.size}</span>
          <div className="codes"><img src={art.bar} alt={`Barcode ${v.barcode}`} style={{ maxWidth: 150 }} /><img src={art.qr} alt="QR code" width={56} height={56} /></div>
          <b>{rs(v.sellingPrice)}</b>
        </div>
      ))}</div>
      <div className="form-actions"><button className="btn" onClick={() => window.print()}>Print labels</button></div>
    </Modal>
  );
}

type Tab = 'Stock' | 'Low stock' | 'Reorder' | 'Dead stock' | 'History';

export default function Inventory() {
  const { can, profile } = useAuth();
  const seesCost = ['admin', 'manager', 'inventory', 'accountant'].includes(profile!.role);
  const variants = useRows('product_variants');
  const costs = useRows(seesCost ? 'variant_costs' : null);
  const movements = useRows(seesCost ? 'inventory_movements' : null);
  const [tab, setTab] = useState<Tab>('Stock');
  const [filter, setFilter] = useState({ category: '', color: '', size: '', max: '' });
  const [adjust, setAdjust] = useState<Row | null>(null);
  const [labels, setLabels] = useState<Row | null>(null);

  const cost = (id: string) => costs.rows.find((c) => c.id === id)?.cost ?? 0;
  const active = variants.rows.filter((v) => v.status === 'active');
  const options = (k: string) => [...new Set(active.map((v) => v[k]).filter(Boolean))].sort() as string[];
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const sold30 = (id: string) => -movements.rows.filter((m) => m.variantId === id && m.type === 'sale' && m.createdAt >= since).reduce((s, m) => s + m.delta, 0);
  const base = tab === 'Low stock' ? active.filter((v) => v.qty <= v.minStock)
    : tab === 'Reorder' ? active.filter((v) => v.qty - sold30(v.id) <= v.minStock)
      : tab === 'Dead stock' ? active.filter((v) => v.qty > 0 && !sold30(v.id) && v.createdAt < since)
        : active;
  const shown = base.filter((v) => (!filter.category || v.category === filter.category) && (!filter.color || v.color === filter.color) && (!filter.size || v.size === filter.size) && (!filter.max || v.sellingPrice <= Number(filter.max)));

  return (
    <>
      <PageHead title="Inventory" />
      <div className="stats">
        <Stat label="Items in stock" value={sum(active, (v) => v.qty)} />
        <Stat label="Designs" value={new Set(active.map((v) => v.productId)).size} />
        <Stat label="Low stock" value={active.filter((v) => v.qty > 0 && v.qty <= v.minStock).length} tone="gold" />
        <Stat label="Out of stock" value={active.filter((v) => v.qty <= 0).length} tone="bad" />
        <Stat label="Damaged" value={sum(active, (v) => v.damagedQty)} />
        <Stat label="Reserved" value={sum(active, (v) => v.reservedQty)} />
        {seesCost && <Stat label="Stock value (cost)" value={rs(sum(active, (v) => Math.max(0, v.qty) * cost(v.id)))} />}
        <Stat label="Stock value (retail)" value={rs(sum(active, (v) => Math.max(0, v.qty) * v.sellingPrice))} />
      </div>
      <Tabs<Tab> tabs={seesCost ? ['Stock', 'Low stock', 'Reorder', 'Dead stock', 'History'] : ['Stock', 'Low stock']} value={tab} onChange={setTab} />
      {tab === 'History' ? (
        <Table title="Stock movements" rows={movements.rows} loading={movements.loading} error={movements.error} columns={[
          col('Date', 'createdAt', stamp), col('SKU', 'sku'), col('Product', 'productName'), col('Design', 'designNumber'), col('Type', 'type', (v) => <Badge value={v} />),
          col('Change', 'delta', (v) => (v > 0 ? `+${v}` : String(v)), true), col('After', 'qtyAfter', String, true), col('Reason', 'reason'), col('By', 'createdByName'),
        ]} />
      ) : (
        <>
          {tab === 'Reorder' && <p className="muted">Items that will reach minimum stock if the next 30 days sell like the last 30.</p>}
          {tab === 'Dead stock' && <p className="muted">In stock for over 30 days with no sale in the last 30 days.</p>}
          <Table title="Inventory" rows={shown} loading={variants.loading} error={variants.error}
            toolbar={<>
              {(['category', 'color', 'size'] as const).map((k) => <select key={k} aria-label={k} value={filter[k]} onChange={(e) => setFilter({ ...filter, [k]: e.target.value })}><option value="">All {k === 'category' ? 'categories' : `${k}s`}</option>{options(k).map((o) => <option key={o}>{o}</option>)}</select>)}
              <input type="number" className="mini" placeholder="Max price" aria-label="Maximum price" value={filter.max} onChange={(e) => setFilter({ ...filter, max: e.target.value })} />
            </>}
            columns={[
              col('SKU', 'sku'), col('Barcode', 'barcode'), col('Product', 'productName'), col('Design', 'designNumber'), col('Category', 'category'), col('Color', 'color'), col('Size', 'size'),
              { head: 'Available', num: true, cell: (v) => <span className={v.qty <= v.minStock ? 'bad' : ''}>{v.qty - (v.reservedQty ?? 0)}</span>, value: (v) => v.qty - (v.reservedQty ?? 0) },
              col('Sold', 'soldQty', (v) => v ?? 0, true), col('Returned', 'returnedQty', (v) => v ?? 0, true), col('Damaged', 'damagedQty', (v) => v ?? 0, true),
              ...(seesCost ? [{ head: 'Cost', num: true, cell: (v: Row) => rs(cost(v.id)), value: (v: Row) => cost(v.id) }] : []),
              col('Price', 'sellingPrice', rs, true),
              { head: 'Actions', cell: (v) => <span className="row-actions">
                <button className="icon" title="Labels" onClick={() => setLabels(v)}><Barcode size={16} /></button>
                {can('adjustStock') && <button className="icon" title="Adjust stock" onClick={() => setAdjust(v)}><SlidersHorizontal size={15} /></button>}
              </span> },
            ]} />
        </>
      )}
      {adjust && <FormModal title={`Adjust: ${adjust.productName} ${adjust.color} ${adjust.size}`} onClose={() => setAdjust(null)} initial={{ type: 'add' }}
        fields={[{ name: 'type', label: 'Action', type: 'select', required: true, options: [['add', 'Add stock'], ['remove', 'Remove stock'], ['damage', 'Mark damaged'], ['reserve', 'Reserve'], ['release', 'Release reservation']] }, { name: 'qty', label: 'Quantity', type: 'number', required: true, min: 1, step: 1 }, { name: 'reason', label: 'Reason', required: true, full: true }]}
        submit={(v, rid) => api('adjustStock', { ...v, variantId: adjust.id }, rid)} />}
      {labels && <Labels v={labels} onClose={() => setLabels(null)} />}
    </>
  );
}
