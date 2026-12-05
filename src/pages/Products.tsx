import { Archive, ArchiveRestore, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { Badge, col, FormModal, PageHead, Table, useRun, type Field } from '../components/ui';
import { api, upload } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRows, type Row } from '../lib/data';
import { useSite } from '../lib/site';

const blank: Record<string, string> = { color: '', size: '', barcode: '', purchasePrice: '', sellingPrice: '', wholesalePrice: '', minStock: '2', openingQty: '' };
const HEAD: [string, string, string][] = [['barcode', 'Barcode (auto)', 'text'], ['purchasePrice', 'Cost', 'number'], ['sellingPrice', 'Sale price', 'number'], ['wholesalePrice', 'Wholesale', 'number'], ['minStock', 'Min stock', 'number'], ['openingQty', 'Opening qty', 'number']];

function VariantEditor({ rows, onChange }: { rows: Record<string, any>[]; onChange: (r: Record<string, any>[]) => void }) {
  const { template } = useSite();
  const [first, second] = template.variant;
  const head: [string, string, string][] = [['color', first, 'text'], ['size', second, 'text'], ...HEAD];
  const addRow = () => {
    const last = rows.at(-1) ?? blank;
    onChange([...rows, { ...blank, purchasePrice: last.purchasePrice, sellingPrice: last.sellingPrice, wholesalePrice: last.wholesalePrice }]);
  };
  return (
    <fieldset className="variants">
      <legend>{first} and {second}: only the sale price is required</legend>
      <div className="scroll"><table>
        <thead><tr>{head.map(([k, l]) => <th key={k}>{l}</th>)}<th /></tr></thead>
        <tbody>{rows.map((v, i) => (
          <tr key={v.id || i}>
            {head.map(([k, l, type]) => (
              <td key={k}>{k === 'openingQty' && v.id ? <small>{v.qty} in stock</small> :
                <input className="mini" aria-label={l} type={type} min={0} required={k === 'sellingPrice'} value={v[k] ?? ''} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />}</td>
            ))}
            <td>{!v.id && rows.length > 1 && <button type="button" className="icon" aria-label="Remove row" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <button type="button" className="link" onClick={addRow}>+ Add variant</button>
    </fieldset>
  );
}

/** Parses CSV with quoted values. */
function parseCsv(text: string) {
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1)!.push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1)!.push(cell.replace(/\r$/, '')); rows.push([]); cell = ''; }
    else cell += c;
  }
  rows.at(-1)!.push(cell);
  const [head = [], ...body] = rows.filter((r) => r.some((x) => x.trim()));
  const keys = head.map((h) => h.trim().replace(/^﻿/, ''));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}
const TEMPLATE = 'designNumber,name,category,fabric,brand,color,size,purchasePrice,sellingPrice,wholesalePrice,minStock,openingQty,barcode';

export default function Products() {
  const { settings, can } = useAuth();
  const { template } = useSite();
  const products = useRows('products');
  const variants = useRows('product_variants');
  const costs = useRows('variant_costs');
  const suppliers = useRows('suppliers');
  const [editing, setEditing] = useState<Record<string, any> | null>(null);
  const [run] = useRun();
  const mine = (id: string) => variants.rows.filter((v) => v.productId === id);
  const total = (id: string, key: string) => mine(id).reduce((s, v) => s + (v[key] ?? 0), 0);

  const fields: Field[] = [
    { name: 'name', label: 'Product name', required: true }, { name: 'designNumber', label: 'Design number', hint: 'Optional: filled automatically' }, { name: 'designName', label: 'Design name' },
    { name: 'category', label: 'Category', type: 'select', options: settings.categories }, { name: 'brand', label: 'Brand' }, ...(template.jobs === 'Alterations' ? [{ name: 'fabric', label: 'Fabric' }] : []),
    { name: 'collection', label: 'Collection / season' }, { name: 'supplierId', label: 'Supplier', type: 'select', options: suppliers.rows.map((s) => [s.id, s.name]) },
    { name: 'image', label: 'Product image', type: 'file', accept: 'image/*' }, { name: 'description', label: 'Description', type: 'textarea' },
  ];
  const open = (p?: Row) => setEditing(p
    ? { ...p, variants: mine(p.id).map((v) => ({ ...v, purchasePrice: costs.rows.find((c) => c.id === v.id)?.cost ?? 0 })) }
    : { id: '', variants: [{ ...blank }] });

  const importCsv = (file: File) => run(async () => {
    const grouped = new Map<string, any>();
    for (const r of parseCsv(await file.text())) {
      if (!r.name) throw new Error('Every row needs a name');
      if (r.designNumber && products.rows.some((p) => p.designNumber.toLowerCase() === r.designNumber.toLowerCase())) throw new Error(`Design ${r.designNumber} already exists`);
      const p = grouped.get(r.designNumber || r.name) ?? { name: r.name, designNumber: r.designNumber, category: r.category, fabric: r.fabric, brand: r.brand, variants: [] };
      p.variants.push({ color: r.color, size: r.size, barcode: r.barcode, purchasePrice: r.purchasePrice || 0, sellingPrice: r.sellingPrice || 0, wholesalePrice: r.wholesalePrice || 0, minStock: r.minStock || 0, openingQty: r.openingQty || 0 });
      grouped.set(r.designNumber || r.name, p);
    }
    const all = [...grouped.values()];
    if (!all.length) throw new Error('The file has no rows');
    for (let i = 0; i < all.length; i += 10) await api('importProducts', { products: all.slice(i, i + 10) });
  }, 'Import finished');

  return (
    <>
      <PageHead title={template.productsMenu}>
        {can('importProducts') && <>
          <a className="btn ghost" download="stock-template.csv" href={`data:text/csv,${encodeURIComponent(TEMPLATE)}`}>CSV template</a>
          <label className="btn ghost"><Upload size={15} /> Import CSV<input type="file" accept=".csv" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importCsv(f); }} /></label>
        </>}
        <button className="btn" onClick={() => open()}><Plus size={15} /> Add product</button>
      </PageHead>
      <Table title="Products" rows={products.rows} loading={products.loading} error={products.error} columns={[
        { head: 'Image', cell: (p) => (p.imageUrl ? <img className="thumb" src={p.imageUrl} alt={p.name} /> : <span className="thumb ph" />) },
        col('ID', 'code'), col('Design', 'designNumber'), col('Name', 'name'), col('Category', 'category'), col('Collection', 'collection'),
        { head: 'Variants', num: true, cell: (p) => mine(p.id).length, value: (p) => mine(p.id).length },
        { head: 'Stock', num: true, cell: (p) => total(p.id, 'qty'), value: (p) => total(p.id, 'qty') },
        { head: 'Sold', num: true, cell: (p) => total(p.id, 'soldQty'), value: (p) => total(p.id, 'soldQty') },
        { head: 'Status', cell: (p) => <Badge value={p.status} />, value: (p) => p.status },
        { head: 'Actions', cell: (p) => <span className="row-actions">
          <button className="icon" title="Edit" onClick={() => open(p)}><Pencil size={15} /></button>
          <button className="icon" title={p.status === 'archived' ? 'Restore' : 'Archive'} onClick={() => run(() => api('archiveProduct', { id: p.id, archived: p.status !== 'archived' }), 'Updated')}>{p.status === 'archived' ? <ArchiveRestore size={15} /> : <Archive size={15} />}</button>
        </span> },
      ]} />
      {editing && (
        <FormModal wide title={editing.id ? 'Edit product' : 'Add product'} fields={fields} initial={editing} onClose={() => setEditing(null)}
          submit={async (v, rid) => {
            const imageUrl = v.image ? await upload('products', v.image) : v.imageUrl ?? '';
            const supplierName = suppliers.rows.find((s) => s.id === v.supplierId)?.name ?? '';
            await api('saveProduct', { ...v, image: undefined, id: v.id || undefined, imageUrl, supplierName, variants: v.variants.map((x: Row) => ({ ...x, id: x.id || undefined, purchasePrice: x.purchasePrice || 0, sellingPrice: x.sellingPrice || 0, wholesalePrice: x.wholesalePrice || 0, minStock: x.minStock || 0, openingQty: x.id ? 0 : x.openingQty || 0 })) }, rid);
          }}>
          {(values, set) => <VariantEditor rows={values.variants} onChange={(r) => set('variants', r)} />}
        </FormModal>
      )}
    </>
  );
}
