// Catalog, stock, customers, suppliers, sales, purchases and returns.
import { z } from 'zod';
import { db, fail, newId, now, type Doc, type Unit } from '../core';
import * as s from '../schemas';
import { invoiceTotals, money, pkDate, sum, type PaymentMethod } from '../../../shared/domain';

type Handler = { schema: z.ZodTypeAny; handle: (u: Unit, data: any) => Promise<unknown> };
const h = <S extends z.ZodTypeAny>(schema: S, handle: (u: Unit, data: z.infer<S>) => Promise<unknown>): Handler => ({ schema, handle });

/** Single entry point for stock changes: updates the variant and records the movement. */
async function moveStock(u: Unit, variantId: string, delta: number, type: string, reason: string, refId = '', extra: Doc = {}) {
  const v = await u.need(`product_variants/${variantId}`, 'Product variant');
  const st = await u.settings();
  const qtyAfter = v.qty + delta;
  if (qtyAfter < 0 && !st.allowNegativeStock) fail(`Not enough stock for ${v.productName} (${v.color} ${v.size}). Available: ${v.qty}`);
  await u.update(`product_variants/${variantId}`, { qty: qtyAfter, ...extra });
  u.create('inventory_movements', { date: pkDate(), variantId, sku: v.sku, productName: v.productName, designNumber: v.designNumber, delta, qtyAfter, type, reason, refId });
  if (delta < 0 && qtyAfter <= v.minStock) {
    u.notify(qtyAfter <= 0 ? 'out_of_stock' : 'low_stock', qtyAfter <= 0 ? 'Out of stock' : 'Low stock',
      `${v.productName} ${v.color} ${v.size} (design ${v.designNumber}): ${qtyAfter} left`, ['admin', 'manager', 'inventory'], '/app/inventory', `stock_${variantId}`);
  }
}

async function claimBarcode(u: Unit, barcode: string, variantId: string) {
  const key = `barcodes/${encodeURIComponent(barcode)}`;
  const existing = await u.get(key);
  if (existing && existing.variantId !== variantId) fail(`Barcode ${barcode} is already used by another product`, 'already-exists');
  u.set(key, { variantId });
}

async function saveProductData(u: Unit, p: z.infer<typeof s.product>) {
  const productId = p.id || newId();
  const old = p.id ? await u.need(`products/${p.id}`, 'Product') : null;
  const code = old?.code ?? (await u.nextNo('product', 'PRD'));
  // A design number is optional: the product code stands in for it.
  p = { ...p, designNumber: p.designNumber || old?.designNumber || code };
  const designKey = `design_numbers/${encodeURIComponent(p.designNumber.toLowerCase())}`;
  const taken = await u.get(designKey);
  if (taken && taken.productId !== productId) fail(`Design number ${p.designNumber} already exists`, 'already-exists');
  u.set(designKey, { productId });
  const { variants, id: _id, ...info } = p;
  u.set(`products/${productId}`, { ...(old ?? { createdAt: now(), createdBy: u.actor.uid }), ...info, code, updatedAt: now() });

  for (const input of variants) {
    const variantId = input.id || newId();
    const prev = input.id ? await u.need(`product_variants/${input.id}`, 'Variant') : null;
    if (prev && prev.productId !== productId) fail('Variant belongs to another product', 'invalid-argument');
    const sku = prev?.sku ?? (await u.nextNo('sku', 'SKU'));
    const barcode = input.barcode || prev?.barcode || sku.replace('SKU-', '20000');
    await claimBarcode(u, barcode, variantId);
    const cost = await u.get(`variant_costs/${variantId}`);
    u.set(`product_variants/${variantId}`, {
      ...(prev ?? { createdAt: now(), qty: 0, soldQty: 0, returnedQty: 0, damagedQty: 0, reservedQty: 0 }),
      productId, productName: p.name, designNumber: p.designNumber, designName: p.designName, category: p.category,
      brand: p.brand, imageUrl: p.imageUrl, status: p.status, sku, barcode, color: input.color, size: input.size,
      sellingPrice: input.sellingPrice, wholesalePrice: input.wholesalePrice, minStock: input.minStock, updatedAt: now(),
    });
    // Once stock exists, cost is maintained by the weighted average of purchases.
    u.set(`variant_costs/${variantId}`, { cost: prev && prev.qty > 0 && cost ? cost.cost : input.purchasePrice, productId });
    if (!prev && input.openingQty > 0) await moveStock(u, variantId, input.openingQty, 'opening', 'Opening stock', productId);
  }
  u.audit('saveProduct', productId, { name: p.name, designNumber: p.designNumber, variants: variants.length });
  return { id: productId, code };
}

/** Creates the invoice, deducts stock, records payments and ledgers. All inside the caller's transaction. */
export async function makeSale(u: Unit, d: s.SaleData, exchange?: { credit: number; returnId: string }) {
  const st = await u.settings();
  const customer = d.customerId ? await u.need(`customers/${d.customerId}`, 'Customer') : null;

  const wanted = new Map<string, { qty: number; discount: number }>();
  for (const i of d.items) {
    const cur = wanted.get(i.variantId) ?? { qty: 0, discount: 0 };
    wanted.set(i.variantId, { qty: cur.qty + i.qty, discount: cur.discount + i.discount });
  }
  const lines: Doc[] = [];
  let cost = 0;
  const costs: Doc = {};
  for (const [variantId, w] of wanted) {
    const v = await u.need(`product_variants/${variantId}`, 'Product');
    if (v.status !== 'active') fail(`${v.productName} is archived`);
    if (v.qty - (v.reservedQty ?? 0) < w.qty && !st.allowNegativeStock) fail(`Not enough stock for ${v.productName} (${v.color} ${v.size}). Available: ${v.qty - (v.reservedQty ?? 0)}`);
    const unitPrice = d.wholesale && v.wholesalePrice > 0 ? v.wholesalePrice : v.sellingPrice; // price always from the server
    if (w.discount > unitPrice * w.qty) fail('Line discount exceeds line value', 'invalid-argument');
    const unitCost = (await u.get(`variant_costs/${variantId}`))?.cost ?? 0;
    cost += unitCost * w.qty;
    costs[variantId] = unitCost;
    lines.push({ variantId, productId: v.productId, sku: v.sku, name: v.productName, designNumber: v.designNumber, category: v.category, color: v.color, size: v.size, qty: w.qty, unitPrice, discount: money(w.discount), returnedQty: 0 });
  }

  let pointsValue = 0;
  if (d.redeemPoints > 0) {
    if (!customer || (customer.loyaltyPoints ?? 0) < d.redeemPoints) fail('Not enough loyalty points');
    pointsValue = money(d.redeemPoints * st.loyaltyValue);
  }
  const totals = invoiceTotals(lines as any, d.discount + pointsValue, st.taxPercent);
  if (totals.total < 0 || totals.discount > totals.gross) fail('Discount exceeds invoice value', 'invalid-argument');
  if (!['admin', 'manager'].includes(u.actor.role)) {
    const manualDiscount = totals.discount - pointsValue;
    if (manualDiscount > (totals.gross * st.maxStaffDiscountPercent) / 100 + 0.001) fail(`Discount above ${st.maxStaffDiscountPercent}% needs a manager or admin`, 'permission-denied');
    if (u.actor.role === 'salesperson' && d.useStoreCredit > 0) fail('Store credit must be applied by a cashier', 'permission-denied');
  }

  const creditUsed = money(d.useStoreCredit);
  if (creditUsed > 0 && (!customer || (customer.storeCredit ?? 0) < creditUsed)) fail('Not enough store credit');
  const exchangeApplied = money(Math.min(exchange?.credit ?? 0, totals.total));
  const cashPaid = sum(d.payments, (p) => p.amount);
  const paid = money(cashPaid + creditUsed + exchangeApplied);
  if (paid > totals.total + 0.001) fail('Payment is more than the invoice total. Enter only the amount kept (not the change returned).', 'invalid-argument');
  const balance = money(totals.total - paid);
  if (balance > 0 && !customer) fail('Walk-in sales must be paid in full. Select a registered customer to keep a balance.');

  const saleId = newId();
  const invoiceNo = await u.nextNo('invoice', 'INV');
  for (const l of lines) {
    const v = await u.need(`product_variants/${l.variantId}`);
    await moveStock(u, l.variantId, -l.qty, 'sale', `Invoice ${invoiceNo}`, saleId, { soldQty: (v.soldQty ?? 0) + l.qty });
  }
  const sale = {
    invoiceNo, date: pkDate(), customerId: d.customerId, customerUid: customer?.uid ?? '',
    customerName: customer?.name ?? (d.customerName || 'Walk-in Customer'), customerPhone: customer?.phone ?? d.customerPhone,
    items: lines, ...totals, paid, balance, returnedValue: 0, storeCreditUsed: creditUsed, exchangeApplied, exchangeReturnId: exchange?.returnId ?? '',
    pointsRedeemed: d.redeemPoints, status: balance > 0 ? 'partial' : 'paid', wholesale: d.wholesale, notes: d.notes,
    methods: d.payments.map((p) => p.method),
  };
  u.create('sales', sale, saleId);
  u.create('sale_costs', { date: sale.date, cost: money(cost), unitCosts: costs }, saleId);

  for (const p of d.payments) {
    u.create('payments', { date: sale.date, direction: 'in', amount: p.amount, method: p.method, reference: p.reference, sourceType: 'sale', sourceId: saleId, sourceNo: invoiceNo, customerId: d.customerId, customerUid: customer?.uid ?? '' });
    await u.moveMoney({ amount: p.amount, method: p.method as PaymentMethod, type: 'sale', description: `Sale ${invoiceNo}`, refType: 'sale', refId: saleId });
  }
  if (customer) {
    await u.ledger('customer', d.customerId, totals.total, paid, `Invoice ${invoiceNo}`, saleId);
    const earned = Math.floor((totals.total / 100) * st.loyaltyPer100);
    await u.update(`customers/${d.customerId}`, {
      totalPurchases: money((customer.totalPurchases ?? 0) + totals.total), totalPaid: money((customer.totalPaid ?? 0) + paid),
      visits: (customer.visits ?? 0) + 1, lastPurchase: sale.date,
      storeCredit: money((customer.storeCredit ?? 0) - creditUsed),
      loyaltyPoints: (customer.loyaltyPoints ?? 0) - d.redeemPoints + earned,
    });
  }
  u.notify('new_sale', 'New sale', `${invoiceNo} — Rs ${totals.total.toLocaleString('en-PK')} (${sale.customerName})`, ['admin', 'manager'], '/app/reports');
  if (balance > 0) u.notify('pending_payment', 'Pending payment', `${sale.customerName} owes Rs ${balance} on ${invoiceNo}`, ['admin', 'manager', 'accountant'], '/app/customers');
  u.audit('createSale', saleId, { invoiceNo, total: totals.total, paid });
  return { id: saleId, invoiceNo, total: totals.total, paid, balance };
}

const returnSchema = z.object({
  saleId: s.id,
  items: z.array(z.object({ variantId: s.id, qty: s.qty, condition: z.enum(['good', 'damaged']) })).min(1).max(100),
  reason: s.req, settlement: z.enum(['refund', 'credit']).default('refund'), refundMethod: s.method,
  exchange: z.object({ items: z.array(s.saleItem).min(1), payments: z.array(s.payment).default([]) }).optional(),
});

async function makeReturn(u: Unit, d: z.infer<typeof returnSchema>) {
  const sale = await u.need(`sales/${d.saleId}`, 'Invoice');
  const costDoc = await u.get(`sale_costs/${d.saleId}`);
  const customer = sale.customerId ? await u.need(`customers/${sale.customerId}`) : null;
  const items: Doc[] = sale.items.map((i: Doc) => ({ ...i }));
  // Spread invoice-level discount and tax proportionally over the lines.
  const lineNet = sum(items, (i) => i.qty * i.unitPrice - i.discount);
  const factor = lineNet ? sale.total / lineNet : 0;
  const returned: Doc[] = [];
  let value = 0, restockedCost = 0;
  for (const r of d.items) {
    const line = items.find((i) => i.variantId === r.variantId) ?? fail('Item is not on this invoice', 'invalid-argument');
    if (line.returnedQty + r.qty > line.qty) fail(`Only ${line.qty - line.returnedQty} of ${line.name} can still be returned`);
    line.returnedQty += r.qty;
    const lineValue = money(((line.qty * line.unitPrice - line.discount) / line.qty) * r.qty * factor);
    value = money(value + lineValue);
    if (r.condition === 'good') restockedCost = money(restockedCost + (costDoc?.unitCosts?.[r.variantId] ?? 0) * r.qty);
    returned.push({ variantId: r.variantId, name: line.name, designNumber: line.designNumber, color: line.color, size: line.size, qty: r.qty, value: lineValue, condition: r.condition });
  }
  value = money(Math.min(value, sale.total - (sale.returnedValue ?? 0)));

  const returnId = newId();
  const returnNo = await u.nextNo('return', 'RET');
  for (const r of returned) {
    const v = await u.need(`product_variants/${r.variantId}`);
    if (r.condition === 'good') {
      await moveStock(u, r.variantId, r.qty, 'return', `Return ${returnNo}`, returnId, { returnedQty: (v.returnedQty ?? 0) + r.qty });
    } else {
      await u.update(`product_variants/${r.variantId}`, { returnedQty: (v.returnedQty ?? 0) + r.qty, damagedQty: (v.damagedQty ?? 0) + r.qty });
      u.create('inventory_movements', { date: pkDate(), variantId: r.variantId, sku: v.sku, productName: v.productName, designNumber: v.designNumber, delta: 0, qtyAfter: v.qty, type: 'damaged_return', reason: `Return ${returnNo}: ${r.qty} damaged, not restocked`, refId: returnId });
    }
  }

  // First clear anything still owed on this invoice; only the remainder is owed back.
  const clearsBalance = money(Math.min(value, sale.balance));
  let owedBack = money(value - clearsBalance);
  if (customer) {
    await u.ledger('customer', sale.customerId, 0, value, `Return ${returnNo} against ${sale.invoiceNo}`, returnId);
    await u.update(`customers/${sale.customerId}`, { totalReturns: money((customer.totalReturns ?? 0) + value) });
  }
  await u.update(`sales/${d.saleId}`, {
    items, returnedValue: money((sale.returnedValue ?? 0) + value), balance: money(sale.balance - clearsBalance),
    status: items.every((i) => i.returnedQty === i.qty) ? 'returned' : 'partially_returned',
  });

  let exchangeResult: Doc | null = null;
  let exchangeUsed = 0;
  if (d.exchange) {
    exchangeResult = await makeSale(u, {
      customerId: sale.customerId, customerName: sale.customerName, customerPhone: sale.customerPhone, items: d.exchange.items,
      payments: d.exchange.payments, discount: 0, wholesale: sale.wholesale, useStoreCredit: 0, redeemPoints: 0, notes: `Exchange for ${sale.invoiceNo}`,
    }, { credit: owedBack, returnId }) as Doc;
    exchangeUsed = money(Math.min(owedBack, exchangeResult.total));
    owedBack = money(owedBack - exchangeUsed);
    // The credit moved to the new invoice, so debit it back on the customer ledger.
    if (customer && exchangeUsed > 0) await u.ledger('customer', sale.customerId, exchangeUsed, 0, `Credit moved to ${exchangeResult.invoiceNo}`, returnId);
  }

  let refunded = 0, credited = 0;
  if (owedBack > 0) {
    if (d.settlement === 'credit') {
      if (!customer) fail('Store credit needs a registered customer');
      credited = owedBack;
      const fresh = await u.need(`customers/${sale.customerId}`);
      await u.update(`customers/${sale.customerId}`, { storeCredit: money((fresh.storeCredit ?? 0) + credited) });
    } else {
      refunded = owedBack;
      await u.moveMoney({ amount: -refunded, method: d.refundMethod, type: 'refund', description: `Refund ${returnNo}`, refType: 'return', refId: returnId });
      u.create('payments', { date: pkDate(), direction: 'out', amount: refunded, method: d.refundMethod, reference: '', sourceType: 'return', sourceId: returnId, sourceNo: returnNo, customerId: sale.customerId, customerUid: sale.customerUid ?? '' });
    }
    // Either way the amount no longer sits as a negative balance on the account.
    if (customer) await u.ledger('customer', sale.customerId, owedBack, 0, d.settlement === 'credit' ? `Converted to store credit (${returnNo})` : `Refund paid (${returnNo})`, returnId);
  }
  u.create('returns', {
    returnNo, date: pkDate(), saleId: d.saleId, invoiceNo: sale.invoiceNo, customerId: sale.customerId, customerUid: sale.customerUid ?? '',
    customerName: sale.customerName, items: returned, value, restockedCost, reason: d.reason, type: d.exchange ? 'exchange' : 'return',
    adjustedBalance: clearsBalance, refunded, credited, exchangeUsed, exchangeInvoiceNo: exchangeResult?.invoiceNo ?? '',
  }, returnId);
  u.audit('createReturn', returnId, { returnNo, value, refunded, credited });
  return { id: returnId, returnNo, value, refunded, credited, exchange: exchangeResult };
}

const purchaseSchema = z.object({
  supplierId: s.id, supplierInvoice: s.text, purchaseDate: s.date, notes: s.text, receive: z.boolean().default(true),
  items: z.array(z.object({ variantId: s.id, qty: s.qty, unitCost: s.amount })).min(1).max(100),
  paid: s.amount.default(0), method: s.method,
});

/** Stock in at weighted average cost; the supplier becomes a creditor for goods received. */
async function receive(u: Unit, purchaseId: string) {
  const p = await u.need(`purchases/${purchaseId}`, 'Purchase');
  if (p.status !== 'ordered') fail('This purchase is already received');
  for (const item of p.items) {
    const v = await u.need(`product_variants/${item.variantId}`, 'Variant');
    const old = (await u.get(`variant_costs/${item.variantId}`))?.cost ?? 0;
    const base = Math.max(0, v.qty);
    const avg = money((base * old + item.qty * item.unitCost) / (base + item.qty));
    u.set(`variant_costs/${item.variantId}`, { cost: avg, productId: v.productId });
    await moveStock(u, item.variantId, item.qty, 'purchase', `Purchase ${p.purchaseNo}`, purchaseId);
  }
  // Anything paid in advance on the order was already debited to the ledger as a payment.
  await u.ledger('supplier', p.supplierId, p.total, 0, `Purchase ${p.purchaseNo}`, purchaseId);
  await u.update(`purchases/${purchaseId}`, { status: 'received', receivedDate: pkDate() });
}

export const trade: Record<string, Handler> = {
  saveProduct: h(s.product, saveProductData),
  importProducts: h(z.object({ products: z.array(s.product).min(1).max(30) }), async (u, d) => {
    for (const p of d.products) await saveProductData(u, p);
    return { count: d.products.length };
  }),
  archiveProduct: h(z.object({ id: s.id, archived: z.boolean() }), async (u, d) => {
    const status = d.archived ? 'archived' : 'active';
    await u.update(`products/${d.id}`, { status });
    for (const v of await u.query(db().collection('product_variants').where('productId', '==', d.id))) await u.update(`product_variants/${v.id}`, { status });
    u.audit('archiveProduct', d.id, { status });
  }),
  adjustStock: h(z.object({ variantId: s.id, type: z.enum(['add', 'remove', 'damage', 'reserve', 'release']), qty: s.qty, reason: s.req }), async (u, d) => {
    const v = await u.need(`product_variants/${d.variantId}`, 'Variant');
    if (d.type === 'reserve' || d.type === 'release') {
      const reservedQty = (v.reservedQty ?? 0) + (d.type === 'reserve' ? d.qty : -d.qty);
      if (reservedQty < 0 || reservedQty > v.qty) fail('Reserved quantity must be between 0 and stock on hand');
      await u.update(`product_variants/${d.variantId}`, { reservedQty });
      u.create('inventory_movements', { date: pkDate(), variantId: d.variantId, sku: v.sku, productName: v.productName, designNumber: v.designNumber, delta: 0, qtyAfter: v.qty, type: d.type, reason: `${d.qty}: ${d.reason}`, refId: '' });
    } else {
      await moveStock(u, d.variantId, d.type === 'add' ? d.qty : -d.qty, d.type === 'damage' ? 'damaged' : 'adjustment', d.reason, '',
        d.type === 'damage' ? { damagedQty: (v.damagedQty ?? 0) + d.qty } : {});
    }
    u.audit('adjustStock', d.variantId, d);
  }),

  saveCustomer: h(z.object({ id: s.id.optional(), name: s.req, phone: s.req, whatsapp: s.text, email: z.union([s.email, z.literal('')]).default(''), address: s.text, notes: s.text, discountPercent: z.coerce.number().min(0).max(100).default(0), measurements: s.text }), async (u, d) => {
    const { id, ...info } = d;
    if (id) { await u.update(`customers/${id}`, info); u.audit('saveCustomer', id); return { id }; }
    const code = await u.nextNo('customer', 'CUS');
    const newCustomer = u.create('customers', { ...info, code, registeredOn: pkDate(), balance: 0, totalPurchases: 0, totalPaid: 0, totalReturns: 0, storeCredit: 0, loyaltyPoints: 0, visits: 0, uid: '' });
    return { id: newCustomer };
  }),
  recordVisit: h(z.object({ count: z.coerce.number().int().min(1).max(50).default(1) }), async (u, d) => {
    const key = `footfall/${pkDate()}`;
    const cur = await u.get(key);
    u.set(key, { date: pkDate(), count: (cur?.count ?? 0) + d.count });
  }),

  createSale: h(s.sale, (u, d) => makeSale(u, d)),

  receivePayment: h(z.object({ customerId: s.id, saleId: s.id.optional(), amount: s.positive, method: s.method, reference: s.text }), async (u, d) => {
    const customer = await u.need(`customers/${d.customerId}`, 'Customer');
    if (d.amount > customer.balance + 0.001) fail(`Customer only owes Rs ${customer.balance}`);
    let open: Doc[];
    if (d.saleId) {
      const one = await u.need(`sales/${d.saleId}`, 'Invoice');
      if (one.customerId !== d.customerId) fail('Invoice belongs to another customer', 'invalid-argument');
      if (d.amount > one.balance + 0.001) fail(`Invoice balance is only Rs ${one.balance}`);
      open = [one];
    } else {
      open = (await u.query(db().collection('sales').where('customerId', '==', d.customerId))).filter((x) => x.balance > 0).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    let left = d.amount;
    for (const sale of open) {
      if (left <= 0) break;
      const part = money(Math.min(left, sale.balance));
      if (part <= 0) continue;
      left = money(left - part);
      const balance = money(sale.balance - part);
      await u.update(`sales/${sale.id}`, { paid: money(sale.paid + part), balance, ...(balance === 0 && sale.status === 'partial' ? { status: 'paid' } : {}) });
    }
    const payId = u.create('payments', { date: pkDate(), direction: 'in', amount: d.amount, method: d.method, reference: d.reference, sourceType: d.saleId ? 'sale' : 'account', sourceId: d.saleId ?? d.customerId, sourceNo: open[0]?.invoiceNo ?? '', customerId: d.customerId, customerUid: customer.uid ?? '' });
    await u.moveMoney({ amount: d.amount, method: d.method, type: 'customer_payment', description: `Payment from ${customer.name}`, refType: 'payment', refId: payId });
    await u.ledger('customer', d.customerId, 0, d.amount, 'Payment received', payId);
    await u.update(`customers/${d.customerId}`, { totalPaid: money((customer.totalPaid ?? 0) + d.amount) });
    u.audit('receivePayment', d.customerId, { amount: d.amount });
    return { id: payId };
  }),

  /** Shop history from before the ERP: changes the customer's khata only, never stock or cash. */
  addKhataEntry: h(z.object({ customerId: s.id, type: z.enum(['purchase', 'payment']), date: s.date, amount: s.positive, description: s.req }), async (u, d) => {
    if (d.date > pkDate()) fail('Date cannot be in the future', 'invalid-argument');
    const customer = await u.need(`customers/${d.customerId}`, 'Customer');
    const bought = d.type === 'purchase';
    await u.ledger('customer', d.customerId, bought ? d.amount : 0, bought ? 0 : d.amount, d.description, '', d.date);
    const key = bought ? 'totalPurchases' : 'totalPaid';
    await u.update(`customers/${d.customerId}`, { [key]: money((customer[key] ?? 0) + d.amount) });
    u.audit('addKhataEntry', d.customerId, d);
  }),

  saveSupplier: h(z.object({ id: s.id.optional(), name: s.req, phone: s.text, email: s.text, address: s.text, notes: s.text }), async (u, d) => {
    const { id, ...info } = d;
    if (id) { await u.update(`suppliers/${id}`, info); return { id }; }
    return { id: u.create('suppliers', { ...info, code: await u.nextNo('supplier', 'SUP'), balance: 0 }) };
  }),

  createPurchase: h(purchaseSchema, async (u, d) => {
    const supplier = await u.need(`suppliers/${d.supplierId}`, 'Supplier');
    const items: Doc[] = [];
    for (const i of d.items) {
      const v = await u.need(`product_variants/${i.variantId}`, 'Variant');
      items.push({ ...i, name: v.productName, designNumber: v.designNumber, color: v.color, size: v.size, returnedQty: 0 });
    }
    const total = sum(items, (i) => i.qty * i.unitCost);
    if (d.paid > total) fail('Paid amount exceeds purchase total', 'invalid-argument');
    const purchaseNo = await u.nextNo('purchase', 'PUR');
    const purchaseId = u.create('purchases', { purchaseNo, date: d.purchaseDate, supplierId: d.supplierId, supplierName: supplier.name, supplierInvoice: d.supplierInvoice, notes: d.notes, items, total, paid: d.paid, returnedValue: 0, method: d.method, status: 'ordered' });
    if (d.paid > 0) {
      await u.moveMoney({ amount: -d.paid, method: d.method, type: 'supplier_payment', description: `Paid ${supplier.name} (${purchaseNo})`, refType: 'purchase', refId: purchaseId });
      u.create('payments', { date: pkDate(), direction: 'out', amount: d.paid, method: d.method, reference: '', sourceType: 'purchase', sourceId: purchaseId, sourceNo: purchaseNo, supplierId: d.supplierId });
      await u.ledger('supplier', d.supplierId, 0, d.paid, `Payment with ${purchaseNo}`, purchaseId);
    }
    if (d.receive) await receive(u, purchaseId);
    u.audit('createPurchase', purchaseId, { purchaseNo, total });
    return { id: purchaseId, purchaseNo };
  }),
  receivePurchase: h(z.object({ id: s.id }), async (u, d) => { await receive(u, d.id); u.audit('receivePurchase', d.id); }),
  paySupplier: h(z.object({ supplierId: s.id, amount: s.positive, method: s.method, reference: s.text }), async (u, d) => {
    const supplier = await u.need(`suppliers/${d.supplierId}`, 'Supplier');
    if (d.amount > supplier.balance + 0.001) fail(`You only owe this supplier Rs ${supplier.balance}`);
    const payId = u.create('payments', { date: pkDate(), direction: 'out', amount: d.amount, method: d.method, reference: d.reference, sourceType: 'supplier', sourceId: d.supplierId, sourceNo: supplier.code, supplierId: d.supplierId });
    await u.moveMoney({ amount: -d.amount, method: d.method, type: 'supplier_payment', description: `Paid ${supplier.name}`, refType: 'payment', refId: payId });
    await u.ledger('supplier', d.supplierId, 0, d.amount, 'Payment made', payId);
    u.audit('paySupplier', d.supplierId, { amount: d.amount });
  }),
  supplierReturn: h(z.object({ purchaseId: s.id, variantId: s.id, qty: s.qty, reason: s.req }), async (u, d) => {
    const p = await u.need(`purchases/${d.purchaseId}`, 'Purchase');
    if (p.status !== 'received') fail('Only received goods can be returned');
    const items: Doc[] = p.items.map((i: Doc) => ({ ...i }));
    const line = items.find((i) => i.variantId === d.variantId) ?? fail('Item not on this purchase', 'invalid-argument');
    if (line.returnedQty + d.qty > line.qty) fail('Return quantity exceeds purchased quantity');
    line.returnedQty += d.qty;
    const value = money(d.qty * line.unitCost);
    await moveStock(u, d.variantId, -d.qty, 'supplier_return', d.reason, d.purchaseId);
    // A negative balance afterwards means the supplier owes the shop.
    await u.ledger('supplier', p.supplierId, 0, value, `Goods returned (${p.purchaseNo})`, d.purchaseId);
    await u.update(`purchases/${d.purchaseId}`, { items, returnedValue: money(p.returnedValue + value) });
    u.audit('supplierReturn', d.purchaseId, { value, reason: d.reason });
  }),

  createReturn: h(returnSchema, makeReturn),
};
