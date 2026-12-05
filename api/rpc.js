// server/vercel.ts
import { createHash } from "node:crypto";
import { getAuth as getAuth2 } from "firebase-admin/auth";
import { HttpsError as HttpsError3 } from "firebase-functions/v2/https";

// functions/src/core.ts
import { AsyncLocalStorage } from "node:async_hooks";
import { getFirestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

// shared/domain.ts
var STAFF_ROLES = ["admin", "manager", "cashier", "salesperson", "inventory", "accountant", "tailor", "delivery"];
var A = ["admin"];
var AM = ["admin", "manager"];
var SELL = ["admin", "manager", "cashier", "salesperson"];
var COUNTER = ["admin", "manager", "cashier"];
var STOCK = ["admin", "manager", "inventory"];
var MONEY = ["admin", "accountant"];
var STAFF = [...STAFF_ROLES];
var ACTIONS = {
  createStaffUser: A,
  setUserRole: A,
  setUserActive: A,
  inviteCustomer: AM,
  saveSettings: A,
  saveAccount: A,
  exportBackup: A,
  saveProduct: STOCK,
  archiveProduct: STOCK,
  adjustStock: STOCK,
  importProducts: STOCK,
  saveCustomer: SELL,
  recordVisit: SELL,
  receivePayment: [...COUNTER, "accountant"],
  createSale: SELL,
  addKhataEntry: A,
  saveSupplier: [...STOCK, "accountant"],
  createPurchase: STOCK,
  receivePurchase: STOCK,
  supplierReturn: STOCK,
  paySupplier: [...AM, "accountant"],
  saveAlteration: SELL,
  setAlterationStatus: [...SELL, "tailor"],
  alterationPayment: COUNTER,
  createReturn: COUNTER,
  addExpense: [...AM, "accountant"],
  reverseExpense: MONEY,
  saveEmployee: A,
  checkIn: STAFF,
  checkOut: STAFF,
  markAttendance: AM,
  decideDeduction: A,
  requestLeave: STAFF,
  decideLeave: AM,
  addAdvance: MONEY,
  addAdjustment: A,
  generatePayroll: MONEY,
  approvePayroll: A,
  discardPayroll: MONEY,
  paySalary: MONEY,
  cashMovement: MONEY,
  transfer: MONEY,
  reverseTransaction: A,
  closeCash: [...COUNTER, "accountant"],
  markRead: STAFF
};
var can = (role, action) => !!role && !!ACTIONS[action]?.includes(role);
var PAYMENT_METHODS = ["cash", "bank", "card", "jazzcash", "easypaisa", "other"];
var METHOD_ACCOUNT = { cash: "cash", bank: "bank", card: "bank", jazzcash: "jazzcash", easypaisa: "easypaisa", other: "cash" };
var DEFAULT_ACCOUNTS = [
  { id: "cash", name: "Cash in Hand", type: "cash" },
  { id: "bank", name: "Bank Account", type: "bank" },
  { id: "jazzcash", name: "JazzCash", type: "wallet" },
  { id: "easypaisa", name: "Easypaisa", type: "wallet" }
];
var CATEGORIES = ["Men's Suits", "Women's Suits", "Unstitched Suits", "Stitched Suits", "Shalwar Kameez", "Kurta", "Shirts", "Trousers", "Dupattas", "Accessories"];
var EXPENSE_CATEGORIES = ["Rent", "Electricity", "Gas", "Internet", "Water", "Salaries", "Transportation", "Packaging", "Cleaning", "Maintenance", "Repairs", "Marketing", "Food", "Alteration Work", "Other"];
var ALTERATION_STATUSES = ["Received", "Pending", "In Progress", "Completed", "Ready for Pickup", "Delivered", "Cancelled"];
var DEFAULT_SETTINGS = {
  shopName: "My Clothing Shop",
  phone: "",
  address: "",
  invoiceFooter: "Thank you for shopping with us!",
  categories: CATEGORIES,
  expenseCategories: EXPENSE_CATEGORIES,
  taxPercent: 0,
  maxStaffDiscountPercent: 10,
  allowNegativeStock: false,
  loyaltyPer100: 1,
  loyaltyValue: 1,
  officeStart: "09:00",
  officeEnd: "20:00",
  graceMinutes: 10,
  workingDays: [1, 2, 3, 4, 5, 6],
  latePolicy: "manual",
  lateFixedAmount: 0,
  latePerMinute: 0,
  absenceDeductionPerDay: 0,
  attendanceMode: "both",
  geofence: { enabled: false, lat: 0, lng: 0, radiusM: 150 },
  salaryDay: 1
};
var money = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
var sum = (rows, f) => money(rows.reduce((t, r) => t + (f(r) || 0), 0));
var PKT = 5 * 36e5;
var pkDate = (d = /* @__PURE__ */ new Date()) => new Date(d.getTime() + PKT).toISOString().slice(0, 10);
var pkTime = (d = /* @__PURE__ */ new Date()) => new Date(d.getTime() + PKT).toISOString().slice(11, 16);
var addDays = (date2, n) => new Date(Date.parse(date2 + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
var weekday = (date2) => (/* @__PURE__ */ new Date(date2 + "T00:00:00Z")).getUTCDay();
var minutesOf = (hhmm) => {
  const [h3, m] = hhmm.split(":").map(Number);
  return h3 * 60 + m;
};
var lateMinutes = (checkIn, start, grace) => Math.max(0, minutesOf(checkIn) - minutesOf(start) - grace);
function lateProposal(minutes, s) {
  if (minutes <= 0) return 0;
  if (s.latePolicy === "fixed") return money(s.lateFixedAmount);
  if (s.latePolicy === "perMinute") return money(minutes * s.latePerMinute);
  return 0;
}
function invoiceTotals(lines, invoiceDiscount = 0, taxPercent = 0) {
  const gross = sum(lines, (l) => l.qty * l.unitPrice);
  const lineDiscount = sum(lines, (l) => l.discount || 0);
  const discount = money(lineDiscount + invoiceDiscount);
  const taxable = money(gross - discount);
  const tax = money(taxable * taxPercent / 100);
  return { gross, discount, tax, total: money(taxable + tax) };
}
function computePayroll(i) {
  const basic = money(i.salaryType === "daily" ? i.salary * i.daysPresent : i.salary);
  const beforeAdvance = money(basic + i.bonus + i.overtime - i.lateDeduction - i.absenceDeduction - i.otherDeduction);
  const wanted = i.installment > 0 ? Math.min(i.installment, i.advanceOutstanding) : i.advanceOutstanding;
  const advanceRecovery = money(Math.max(0, Math.min(wanted, beforeAdvance)));
  return { basic, advanceRecovery, net: money(Math.max(0, beforeAdvance - advanceRecovery)) };
}

// functions/src/core.ts
var tenant = new AsyncLocalStorage();
var inTenant = (site, fn) => tenant.run(site, fn);
var siteId = () => tenant.getStore() ?? "";
var db = () => {
  const fs = getFirestore();
  const site = siteId();
  const at = (path) => site ? `tenants/${site}/${path}` : path;
  return {
    doc: (path) => fs.doc(at(path)),
    collection: (name) => fs.collection(at(name)),
    listCollections: () => site ? fs.doc(`tenants/${site}`).listCollections() : fs.listCollections(),
    batch: () => fs.batch(),
    runTransaction: (fn) => fs.runTransaction(fn)
  };
};
var fail = (message, code = "failed-precondition") => {
  throw new HttpsError(code, message);
};
var now = () => (/* @__PURE__ */ new Date()).toISOString();
var newId = () => db().collection("_").doc().id;
var Unit = class {
  constructor(tx, actor) {
    this.tx = tx;
    this.actor = actor;
  }
  tx;
  actor;
  cache = /* @__PURE__ */ new Map();
  dirty = /* @__PURE__ */ new Set();
  async get(path) {
    if (!this.cache.has(path)) {
      const snap = await this.tx.get(db().doc(path));
      this.cache.set(path, snap.exists ? { ...snap.data(), id: snap.id } : null);
    }
    const d = this.cache.get(path);
    return d ? { ...d } : null;
  }
  async need(path, label = "Record") {
    return await this.get(path) ?? fail(`${label} not found`, "not-found");
  }
  async query(q) {
    const snap = await this.tx.get(q);
    return snap.docs.map((d) => {
      const path = d.ref.path.replace(/^tenants\/[^/]+\//, "");
      if (!this.cache.has(path)) this.cache.set(path, { ...d.data(), id: d.id });
      return { ...this.cache.get(path) };
    });
  }
  set(path, data) {
    this.cache.set(path, { ...data, id: path.split("/").pop() });
    this.dirty.add(path);
  }
  async update(path, patch) {
    const cur = await this.need(path);
    this.set(path, { ...cur, ...patch, updatedAt: now() });
  }
  create(collection, data, id2 = newId()) {
    const row = { createdAt: now(), createdBy: this.actor.uid, createdByName: this.actor.name, ...data };
    this.set(`${collection}/${id2}`, row);
    return id2;
  }
  flush() {
    for (const path of this.dirty) {
      const data = this.cache.get(path);
      this.tx.set(db().doc(path), JSON.parse(JSON.stringify(data)));
    }
  }
  async settings() {
    return { ...DEFAULT_SETTINGS, ...await this.get("settings/business") };
  }
  /** Sequential human-readable numbers, unique because the counter is read inside the transaction. */
  async nextNo(key, prefix) {
    const c = await this.get(`counters/${key}`);
    const n = (c?.n ?? 0) + 1;
    this.set(`counters/${key}`, { n });
    return `${prefix}-${String(n).padStart(5, "0")}`;
  }
  notify(type, title, body, audience, link = "", id2 = newId()) {
    this.set(`notifications/${id2}`, { type, title, body, audience, link, readBy: [], createdAt: now(), date: pkDate() });
  }
  audit(action, target, details = {}) {
    this.create("audit_logs", { action, target, details, date: pkDate(), role: this.actor.role });
  }
  /** The only place account balances change. Positive amount = money in. */
  async moveMoney(e) {
    const amount2 = money(e.amount);
    if (!amount2) fail("Amount must not be zero", "invalid-argument");
    const accountId = e.accountId || METHOD_ACCOUNT[e.method ?? "cash"];
    const account = await this.need(`accounts/${accountId}`, "Account");
    const balance = money(account.balance + amount2);
    await this.update(`accounts/${accountId}`, { balance });
    return this.create("financial_transactions", {
      date: pkDate(),
      amount: amount2,
      accountId,
      accountName: account.name,
      method: e.method ?? account.type,
      type: e.type,
      description: e.description,
      refType: e.refType ?? "",
      refId: e.refId ?? "",
      balanceAfter: balance,
      reversalOf: e.reversalOf ?? "",
      reversed: false
    });
  }
  /** Party ledger. debit raises what a customer owes; for suppliers it raises what we owe. */
  async ledger(partyType, partyId, debit, credit, description, refId = "", date2 = pkDate()) {
    const col = partyType === "customer" ? "customers" : "suppliers";
    const party = await this.need(`${col}/${partyId}`, partyType);
    const balance = money((party.balance ?? 0) + debit - credit);
    await this.update(`${col}/${partyId}`, { balance });
    this.create("ledger_entries", { partyType, partyId, partyUid: party.uid ?? "", date: date2, debit: money(debit), credit: money(credit), balanceAfter: balance, description, refId });
  }
};
async function run(actor, fn) {
  return db().runTransaction(async (tx) => {
    const u = new Unit(tx, actor);
    const result = await fn(u);
    u.flush();
    return result;
  });
}

// functions/src/index.ts
import { randomBytes } from "node:crypto";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore as getFirestore2 } from "firebase-admin/firestore";
import { setGlobalOptions } from "firebase-functions/v2";
import { HttpsError as HttpsError2, onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { z as z4 } from "zod";

// functions/src/schemas.ts
import { z } from "zod";
var id = z.string().min(1).max(128).regex(/^[^/]+$/, "Invalid id");
var text = z.string().trim().max(500).default("");
var req = z.string().trim().min(1, "Required").max(200);
var amount = z.coerce.number().finite().min(0).max(1e10);
var positive = z.coerce.number().finite().positive().max(1e10);
var qty = z.coerce.number().int().min(1).max(1e5);
var date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");
var optDate = z.union([date, z.literal("")]).default("");
var time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM");
var method = z.enum(PAYMENT_METHODS).default("cash");
var staffRole = z.enum(STAFF_ROLES);
var email = z.string().trim().toLowerCase().email().max(200);
var status = z.enum(ALTERATION_STATUSES);
var payment = z.object({ method, amount: positive, reference: text });
var variant = z.object({
  id: id.optional(),
  color: text,
  size: text,
  barcode: text,
  purchasePrice: amount,
  sellingPrice: amount,
  wholesalePrice: amount.default(0),
  minStock: amount.default(0),
  openingQty: z.coerce.number().int().min(0).default(0)
});
var product = z.object({
  id: id.optional(),
  name: req,
  designNumber: text,
  designName: text,
  category: text,
  brand: text,
  fabric: text,
  collection: text,
  supplierId: text,
  supplierName: text,
  description: text,
  imageUrl: z.string().max(2e3).default(""),
  status: z.enum(["active", "archived"]).default("active"),
  variants: z.array(variant).max(100)
});
var saleItem = z.object({ variantId: id, qty, discount: amount.default(0) });
var sale = z.object({
  customerId: z.string().max(128).default(""),
  customerName: text,
  customerPhone: text,
  items: z.array(saleItem).min(1).max(100),
  discount: amount.default(0),
  wholesale: z.boolean().default(false),
  payments: z.array(payment).max(6).default([]),
  useStoreCredit: amount.default(0),
  redeemPoints: z.coerce.number().int().min(0).default(0),
  notes: text
});

// functions/src/handlers/trade.ts
import { z as z2 } from "zod";
var h = (schema, handle) => ({ schema, handle });
async function moveStock(u, variantId, delta, type, reason, refId = "", extra = {}) {
  const v = await u.need(`product_variants/${variantId}`, "Product variant");
  const st = await u.settings();
  const qtyAfter = v.qty + delta;
  if (qtyAfter < 0 && !st.allowNegativeStock) fail(`Not enough stock for ${v.productName} (${v.color} ${v.size}). Available: ${v.qty}`);
  await u.update(`product_variants/${variantId}`, { qty: qtyAfter, ...extra });
  u.create("inventory_movements", { date: pkDate(), variantId, sku: v.sku, productName: v.productName, designNumber: v.designNumber, delta, qtyAfter, type, reason, refId });
  if (delta < 0 && qtyAfter <= v.minStock) {
    u.notify(
      qtyAfter <= 0 ? "out_of_stock" : "low_stock",
      qtyAfter <= 0 ? "Out of stock" : "Low stock",
      `${v.productName} ${v.color} ${v.size} (design ${v.designNumber}): ${qtyAfter} left`,
      ["admin", "manager", "inventory"],
      "/app/inventory",
      `stock_${variantId}`
    );
  }
}
async function claimBarcode(u, barcode, variantId) {
  const key = `barcodes/${encodeURIComponent(barcode)}`;
  const existing = await u.get(key);
  if (existing && existing.variantId !== variantId) fail(`Barcode ${barcode} is already used by another product`, "already-exists");
  u.set(key, { variantId });
}
async function saveProductData(u, p) {
  const productId = p.id || newId();
  const old = p.id ? await u.need(`products/${p.id}`, "Product") : null;
  const code = old?.code ?? await u.nextNo("product", "PRD");
  p = { ...p, designNumber: p.designNumber || old?.designNumber || code };
  const designKey = `design_numbers/${encodeURIComponent(p.designNumber.toLowerCase())}`;
  const taken = await u.get(designKey);
  if (taken && taken.productId !== productId) fail(`Design number ${p.designNumber} already exists`, "already-exists");
  u.set(designKey, { productId });
  const { variants, id: _id, ...info } = p;
  u.set(`products/${productId}`, { ...old ?? { createdAt: now(), createdBy: u.actor.uid }, ...info, code, updatedAt: now() });
  for (const input of variants) {
    const variantId = input.id || newId();
    const prev = input.id ? await u.need(`product_variants/${input.id}`, "Variant") : null;
    if (prev && prev.productId !== productId) fail("Variant belongs to another product", "invalid-argument");
    const sku = prev?.sku ?? await u.nextNo("sku", "SKU");
    const barcode = input.barcode || prev?.barcode || sku.replace("SKU-", "20000");
    await claimBarcode(u, barcode, variantId);
    const cost = await u.get(`variant_costs/${variantId}`);
    u.set(`product_variants/${variantId}`, {
      ...prev ?? { createdAt: now(), qty: 0, soldQty: 0, returnedQty: 0, damagedQty: 0, reservedQty: 0 },
      productId,
      productName: p.name,
      designNumber: p.designNumber,
      designName: p.designName,
      category: p.category,
      brand: p.brand,
      imageUrl: p.imageUrl,
      status: p.status,
      sku,
      barcode,
      color: input.color,
      size: input.size,
      sellingPrice: input.sellingPrice,
      wholesalePrice: input.wholesalePrice,
      minStock: input.minStock,
      updatedAt: now()
    });
    u.set(`variant_costs/${variantId}`, { cost: prev && prev.qty > 0 && cost ? cost.cost : input.purchasePrice, productId });
    if (!prev && input.openingQty > 0) await moveStock(u, variantId, input.openingQty, "opening", "Opening stock", productId);
  }
  u.audit("saveProduct", productId, { name: p.name, designNumber: p.designNumber, variants: variants.length });
  return { id: productId, code };
}
async function makeSale(u, d, exchange) {
  const st = await u.settings();
  const customer = d.customerId ? await u.need(`customers/${d.customerId}`, "Customer") : null;
  const wanted = /* @__PURE__ */ new Map();
  for (const i of d.items) {
    const cur = wanted.get(i.variantId) ?? { qty: 0, discount: 0 };
    wanted.set(i.variantId, { qty: cur.qty + i.qty, discount: cur.discount + i.discount });
  }
  const lines = [];
  let cost = 0;
  const costs = {};
  for (const [variantId, w] of wanted) {
    const v = await u.need(`product_variants/${variantId}`, "Product");
    if (v.status !== "active") fail(`${v.productName} is archived`);
    if (v.qty - (v.reservedQty ?? 0) < w.qty && !st.allowNegativeStock) fail(`Not enough stock for ${v.productName} (${v.color} ${v.size}). Available: ${v.qty - (v.reservedQty ?? 0)}`);
    const unitPrice = d.wholesale && v.wholesalePrice > 0 ? v.wholesalePrice : v.sellingPrice;
    if (w.discount > unitPrice * w.qty) fail("Line discount exceeds line value", "invalid-argument");
    const unitCost = (await u.get(`variant_costs/${variantId}`))?.cost ?? 0;
    cost += unitCost * w.qty;
    costs[variantId] = unitCost;
    lines.push({ variantId, productId: v.productId, sku: v.sku, name: v.productName, designNumber: v.designNumber, category: v.category, color: v.color, size: v.size, qty: w.qty, unitPrice, discount: money(w.discount), returnedQty: 0 });
  }
  let pointsValue = 0;
  if (d.redeemPoints > 0) {
    if (!customer || (customer.loyaltyPoints ?? 0) < d.redeemPoints) fail("Not enough loyalty points");
    pointsValue = money(d.redeemPoints * st.loyaltyValue);
  }
  const totals = invoiceTotals(lines, d.discount + pointsValue, st.taxPercent);
  if (totals.total < 0 || totals.discount > totals.gross) fail("Discount exceeds invoice value", "invalid-argument");
  if (!["admin", "manager"].includes(u.actor.role)) {
    const manualDiscount = totals.discount - pointsValue;
    if (manualDiscount > totals.gross * st.maxStaffDiscountPercent / 100 + 1e-3) fail(`Discount above ${st.maxStaffDiscountPercent}% needs a manager or admin`, "permission-denied");
    if (u.actor.role === "salesperson" && d.useStoreCredit > 0) fail("Store credit must be applied by a cashier", "permission-denied");
  }
  const creditUsed = money(d.useStoreCredit);
  if (creditUsed > 0 && (!customer || (customer.storeCredit ?? 0) < creditUsed)) fail("Not enough store credit");
  const exchangeApplied = money(Math.min(exchange?.credit ?? 0, totals.total));
  const cashPaid = sum(d.payments, (p) => p.amount);
  const paid = money(cashPaid + creditUsed + exchangeApplied);
  if (paid > totals.total + 1e-3) fail("Payment is more than the invoice total. Enter only the amount kept (not the change returned).", "invalid-argument");
  const balance = money(totals.total - paid);
  if (balance > 0 && !customer) fail("Walk-in sales must be paid in full. Select a registered customer to keep a balance.");
  const saleId = newId();
  const invoiceNo = await u.nextNo("invoice", "INV");
  for (const l of lines) {
    const v = await u.need(`product_variants/${l.variantId}`);
    await moveStock(u, l.variantId, -l.qty, "sale", `Invoice ${invoiceNo}`, saleId, { soldQty: (v.soldQty ?? 0) + l.qty });
  }
  const sale2 = {
    invoiceNo,
    date: pkDate(),
    customerId: d.customerId,
    customerUid: customer?.uid ?? "",
    customerName: customer?.name ?? (d.customerName || "Walk-in Customer"),
    customerPhone: customer?.phone ?? d.customerPhone,
    items: lines,
    ...totals,
    paid,
    balance,
    returnedValue: 0,
    storeCreditUsed: creditUsed,
    exchangeApplied,
    exchangeReturnId: exchange?.returnId ?? "",
    pointsRedeemed: d.redeemPoints,
    status: balance > 0 ? "partial" : "paid",
    wholesale: d.wholesale,
    notes: d.notes,
    methods: d.payments.map((p) => p.method)
  };
  u.create("sales", sale2, saleId);
  u.create("sale_costs", { date: sale2.date, cost: money(cost), unitCosts: costs }, saleId);
  for (const p of d.payments) {
    u.create("payments", { date: sale2.date, direction: "in", amount: p.amount, method: p.method, reference: p.reference, sourceType: "sale", sourceId: saleId, sourceNo: invoiceNo, customerId: d.customerId, customerUid: customer?.uid ?? "" });
    await u.moveMoney({ amount: p.amount, method: p.method, type: "sale", description: `Sale ${invoiceNo}`, refType: "sale", refId: saleId });
  }
  if (customer) {
    await u.ledger("customer", d.customerId, totals.total, paid, `Invoice ${invoiceNo}`, saleId);
    const earned = Math.floor(totals.total / 100 * st.loyaltyPer100);
    await u.update(`customers/${d.customerId}`, {
      totalPurchases: money((customer.totalPurchases ?? 0) + totals.total),
      totalPaid: money((customer.totalPaid ?? 0) + paid),
      visits: (customer.visits ?? 0) + 1,
      lastPurchase: sale2.date,
      storeCredit: money((customer.storeCredit ?? 0) - creditUsed),
      loyaltyPoints: (customer.loyaltyPoints ?? 0) - d.redeemPoints + earned
    });
  }
  u.notify("new_sale", "New sale", `${invoiceNo} \u2014 Rs ${totals.total.toLocaleString("en-PK")} (${sale2.customerName})`, ["admin", "manager"], "/app/reports");
  if (balance > 0) u.notify("pending_payment", "Pending payment", `${sale2.customerName} owes Rs ${balance} on ${invoiceNo}`, ["admin", "manager", "accountant"], "/app/customers");
  u.audit("createSale", saleId, { invoiceNo, total: totals.total, paid });
  return { id: saleId, invoiceNo, total: totals.total, paid, balance };
}
var returnSchema = z2.object({
  saleId: id,
  items: z2.array(z2.object({ variantId: id, qty, condition: z2.enum(["good", "damaged"]) })).min(1).max(100),
  reason: req,
  settlement: z2.enum(["refund", "credit"]).default("refund"),
  refundMethod: method,
  exchange: z2.object({ items: z2.array(saleItem).min(1), payments: z2.array(payment).default([]) }).optional()
});
async function makeReturn(u, d) {
  const sale2 = await u.need(`sales/${d.saleId}`, "Invoice");
  const costDoc = await u.get(`sale_costs/${d.saleId}`);
  const customer = sale2.customerId ? await u.need(`customers/${sale2.customerId}`) : null;
  const items = sale2.items.map((i) => ({ ...i }));
  const lineNet = sum(items, (i) => i.qty * i.unitPrice - i.discount);
  const factor = lineNet ? sale2.total / lineNet : 0;
  const returned = [];
  let value = 0, restockedCost = 0;
  for (const r of d.items) {
    const line = items.find((i) => i.variantId === r.variantId) ?? fail("Item is not on this invoice", "invalid-argument");
    if (line.returnedQty + r.qty > line.qty) fail(`Only ${line.qty - line.returnedQty} of ${line.name} can still be returned`);
    line.returnedQty += r.qty;
    const lineValue = money((line.qty * line.unitPrice - line.discount) / line.qty * r.qty * factor);
    value = money(value + lineValue);
    if (r.condition === "good") restockedCost = money(restockedCost + (costDoc?.unitCosts?.[r.variantId] ?? 0) * r.qty);
    returned.push({ variantId: r.variantId, name: line.name, designNumber: line.designNumber, color: line.color, size: line.size, qty: r.qty, value: lineValue, condition: r.condition });
  }
  value = money(Math.min(value, sale2.total - (sale2.returnedValue ?? 0)));
  const returnId = newId();
  const returnNo = await u.nextNo("return", "RET");
  for (const r of returned) {
    const v = await u.need(`product_variants/${r.variantId}`);
    if (r.condition === "good") {
      await moveStock(u, r.variantId, r.qty, "return", `Return ${returnNo}`, returnId, { returnedQty: (v.returnedQty ?? 0) + r.qty });
    } else {
      await u.update(`product_variants/${r.variantId}`, { returnedQty: (v.returnedQty ?? 0) + r.qty, damagedQty: (v.damagedQty ?? 0) + r.qty });
      u.create("inventory_movements", { date: pkDate(), variantId: r.variantId, sku: v.sku, productName: v.productName, designNumber: v.designNumber, delta: 0, qtyAfter: v.qty, type: "damaged_return", reason: `Return ${returnNo}: ${r.qty} damaged, not restocked`, refId: returnId });
    }
  }
  const clearsBalance = money(Math.min(value, sale2.balance));
  let owedBack = money(value - clearsBalance);
  if (customer) {
    await u.ledger("customer", sale2.customerId, 0, value, `Return ${returnNo} against ${sale2.invoiceNo}`, returnId);
    await u.update(`customers/${sale2.customerId}`, { totalReturns: money((customer.totalReturns ?? 0) + value) });
  }
  await u.update(`sales/${d.saleId}`, {
    items,
    returnedValue: money((sale2.returnedValue ?? 0) + value),
    balance: money(sale2.balance - clearsBalance),
    status: items.every((i) => i.returnedQty === i.qty) ? "returned" : "partially_returned"
  });
  let exchangeResult = null;
  let exchangeUsed = 0;
  if (d.exchange) {
    exchangeResult = await makeSale(u, {
      customerId: sale2.customerId,
      customerName: sale2.customerName,
      customerPhone: sale2.customerPhone,
      items: d.exchange.items,
      payments: d.exchange.payments,
      discount: 0,
      wholesale: sale2.wholesale,
      useStoreCredit: 0,
      redeemPoints: 0,
      notes: `Exchange for ${sale2.invoiceNo}`
    }, { credit: owedBack, returnId });
    exchangeUsed = money(Math.min(owedBack, exchangeResult.total));
    owedBack = money(owedBack - exchangeUsed);
    if (customer && exchangeUsed > 0) await u.ledger("customer", sale2.customerId, exchangeUsed, 0, `Credit moved to ${exchangeResult.invoiceNo}`, returnId);
  }
  let refunded = 0, credited = 0;
  if (owedBack > 0) {
    if (d.settlement === "credit") {
      if (!customer) fail("Store credit needs a registered customer");
      credited = owedBack;
      const fresh = await u.need(`customers/${sale2.customerId}`);
      await u.update(`customers/${sale2.customerId}`, { storeCredit: money((fresh.storeCredit ?? 0) + credited) });
    } else {
      refunded = owedBack;
      await u.moveMoney({ amount: -refunded, method: d.refundMethod, type: "refund", description: `Refund ${returnNo}`, refType: "return", refId: returnId });
      u.create("payments", { date: pkDate(), direction: "out", amount: refunded, method: d.refundMethod, reference: "", sourceType: "return", sourceId: returnId, sourceNo: returnNo, customerId: sale2.customerId, customerUid: sale2.customerUid ?? "" });
    }
    if (customer) await u.ledger("customer", sale2.customerId, owedBack, 0, d.settlement === "credit" ? `Converted to store credit (${returnNo})` : `Refund paid (${returnNo})`, returnId);
  }
  u.create("returns", {
    returnNo,
    date: pkDate(),
    saleId: d.saleId,
    invoiceNo: sale2.invoiceNo,
    customerId: sale2.customerId,
    customerUid: sale2.customerUid ?? "",
    customerName: sale2.customerName,
    items: returned,
    value,
    restockedCost,
    reason: d.reason,
    type: d.exchange ? "exchange" : "return",
    adjustedBalance: clearsBalance,
    refunded,
    credited,
    exchangeUsed,
    exchangeInvoiceNo: exchangeResult?.invoiceNo ?? ""
  }, returnId);
  u.audit("createReturn", returnId, { returnNo, value, refunded, credited });
  return { id: returnId, returnNo, value, refunded, credited, exchange: exchangeResult };
}
var purchaseSchema = z2.object({
  supplierId: id,
  supplierInvoice: text,
  purchaseDate: date,
  notes: text,
  receive: z2.boolean().default(true),
  items: z2.array(z2.object({ variantId: id, qty, unitCost: amount })).min(1).max(100),
  paid: amount.default(0),
  method
});
async function receive(u, purchaseId) {
  const p = await u.need(`purchases/${purchaseId}`, "Purchase");
  if (p.status !== "ordered") fail("This purchase is already received");
  for (const item of p.items) {
    const v = await u.need(`product_variants/${item.variantId}`, "Variant");
    const old = (await u.get(`variant_costs/${item.variantId}`))?.cost ?? 0;
    const base = Math.max(0, v.qty);
    const avg = money((base * old + item.qty * item.unitCost) / (base + item.qty));
    u.set(`variant_costs/${item.variantId}`, { cost: avg, productId: v.productId });
    await moveStock(u, item.variantId, item.qty, "purchase", `Purchase ${p.purchaseNo}`, purchaseId);
  }
  await u.ledger("supplier", p.supplierId, p.total, 0, `Purchase ${p.purchaseNo}`, purchaseId);
  await u.update(`purchases/${purchaseId}`, { status: "received", receivedDate: pkDate() });
}
var trade = {
  saveProduct: h(product, saveProductData),
  importProducts: h(z2.object({ products: z2.array(product).min(1).max(30) }), async (u, d) => {
    for (const p of d.products) await saveProductData(u, p);
    return { count: d.products.length };
  }),
  archiveProduct: h(z2.object({ id, archived: z2.boolean() }), async (u, d) => {
    const status2 = d.archived ? "archived" : "active";
    await u.update(`products/${d.id}`, { status: status2 });
    for (const v of await u.query(db().collection("product_variants").where("productId", "==", d.id))) await u.update(`product_variants/${v.id}`, { status: status2 });
    u.audit("archiveProduct", d.id, { status: status2 });
  }),
  adjustStock: h(z2.object({ variantId: id, type: z2.enum(["add", "remove", "damage", "reserve", "release"]), qty, reason: req }), async (u, d) => {
    const v = await u.need(`product_variants/${d.variantId}`, "Variant");
    if (d.type === "reserve" || d.type === "release") {
      const reservedQty = (v.reservedQty ?? 0) + (d.type === "reserve" ? d.qty : -d.qty);
      if (reservedQty < 0 || reservedQty > v.qty) fail("Reserved quantity must be between 0 and stock on hand");
      await u.update(`product_variants/${d.variantId}`, { reservedQty });
      u.create("inventory_movements", { date: pkDate(), variantId: d.variantId, sku: v.sku, productName: v.productName, designNumber: v.designNumber, delta: 0, qtyAfter: v.qty, type: d.type, reason: `${d.qty}: ${d.reason}`, refId: "" });
    } else {
      await moveStock(
        u,
        d.variantId,
        d.type === "add" ? d.qty : -d.qty,
        d.type === "damage" ? "damaged" : "adjustment",
        d.reason,
        "",
        d.type === "damage" ? { damagedQty: (v.damagedQty ?? 0) + d.qty } : {}
      );
    }
    u.audit("adjustStock", d.variantId, d);
  }),
  saveCustomer: h(z2.object({ id: id.optional(), name: req, phone: req, whatsapp: text, email: z2.union([email, z2.literal("")]).default(""), address: text, notes: text, discountPercent: z2.coerce.number().min(0).max(100).default(0), measurements: text }), async (u, d) => {
    const { id: id2, ...info } = d;
    if (id2) {
      await u.update(`customers/${id2}`, info);
      u.audit("saveCustomer", id2);
      return { id: id2 };
    }
    const code = await u.nextNo("customer", "CUS");
    const newCustomer = u.create("customers", { ...info, code, registeredOn: pkDate(), balance: 0, totalPurchases: 0, totalPaid: 0, totalReturns: 0, storeCredit: 0, loyaltyPoints: 0, visits: 0, uid: "" });
    return { id: newCustomer };
  }),
  recordVisit: h(z2.object({ count: z2.coerce.number().int().min(1).max(50).default(1) }), async (u, d) => {
    const key = `footfall/${pkDate()}`;
    const cur = await u.get(key);
    u.set(key, { date: pkDate(), count: (cur?.count ?? 0) + d.count });
  }),
  createSale: h(sale, (u, d) => makeSale(u, d)),
  receivePayment: h(z2.object({ customerId: id, saleId: id.optional(), amount: positive, method, reference: text }), async (u, d) => {
    const customer = await u.need(`customers/${d.customerId}`, "Customer");
    if (d.amount > customer.balance + 1e-3) fail(`Customer only owes Rs ${customer.balance}`);
    let open;
    if (d.saleId) {
      const one = await u.need(`sales/${d.saleId}`, "Invoice");
      if (one.customerId !== d.customerId) fail("Invoice belongs to another customer", "invalid-argument");
      if (d.amount > one.balance + 1e-3) fail(`Invoice balance is only Rs ${one.balance}`);
      open = [one];
    } else {
      open = (await u.query(db().collection("sales").where("customerId", "==", d.customerId))).filter((x) => x.balance > 0).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    let left = d.amount;
    for (const sale2 of open) {
      if (left <= 0) break;
      const part = money(Math.min(left, sale2.balance));
      if (part <= 0) continue;
      left = money(left - part);
      const balance = money(sale2.balance - part);
      await u.update(`sales/${sale2.id}`, { paid: money(sale2.paid + part), balance, ...balance === 0 && sale2.status === "partial" ? { status: "paid" } : {} });
    }
    const payId = u.create("payments", { date: pkDate(), direction: "in", amount: d.amount, method: d.method, reference: d.reference, sourceType: d.saleId ? "sale" : "account", sourceId: d.saleId ?? d.customerId, sourceNo: open[0]?.invoiceNo ?? "", customerId: d.customerId, customerUid: customer.uid ?? "" });
    await u.moveMoney({ amount: d.amount, method: d.method, type: "customer_payment", description: `Payment from ${customer.name}`, refType: "payment", refId: payId });
    await u.ledger("customer", d.customerId, 0, d.amount, "Payment received", payId);
    await u.update(`customers/${d.customerId}`, { totalPaid: money((customer.totalPaid ?? 0) + d.amount) });
    u.audit("receivePayment", d.customerId, { amount: d.amount });
    return { id: payId };
  }),
  /** Shop history from before the ERP: changes the customer's khata only, never stock or cash. */
  addKhataEntry: h(z2.object({ customerId: id, type: z2.enum(["purchase", "payment"]), date, amount: positive, description: req }), async (u, d) => {
    if (d.date > pkDate()) fail("Date cannot be in the future", "invalid-argument");
    const customer = await u.need(`customers/${d.customerId}`, "Customer");
    const bought = d.type === "purchase";
    await u.ledger("customer", d.customerId, bought ? d.amount : 0, bought ? 0 : d.amount, d.description, "", d.date);
    const key = bought ? "totalPurchases" : "totalPaid";
    await u.update(`customers/${d.customerId}`, { [key]: money((customer[key] ?? 0) + d.amount) });
    u.audit("addKhataEntry", d.customerId, d);
  }),
  saveSupplier: h(z2.object({ id: id.optional(), name: req, phone: text, email: text, address: text, notes: text }), async (u, d) => {
    const { id: id2, ...info } = d;
    if (id2) {
      await u.update(`suppliers/${id2}`, info);
      return { id: id2 };
    }
    return { id: u.create("suppliers", { ...info, code: await u.nextNo("supplier", "SUP"), balance: 0 }) };
  }),
  createPurchase: h(purchaseSchema, async (u, d) => {
    const supplier = await u.need(`suppliers/${d.supplierId}`, "Supplier");
    const items = [];
    for (const i of d.items) {
      const v = await u.need(`product_variants/${i.variantId}`, "Variant");
      items.push({ ...i, name: v.productName, designNumber: v.designNumber, color: v.color, size: v.size, returnedQty: 0 });
    }
    const total = sum(items, (i) => i.qty * i.unitCost);
    if (d.paid > total) fail("Paid amount exceeds purchase total", "invalid-argument");
    const purchaseNo = await u.nextNo("purchase", "PUR");
    const purchaseId = u.create("purchases", { purchaseNo, date: d.purchaseDate, supplierId: d.supplierId, supplierName: supplier.name, supplierInvoice: d.supplierInvoice, notes: d.notes, items, total, paid: d.paid, returnedValue: 0, method: d.method, status: "ordered" });
    if (d.paid > 0) {
      await u.moveMoney({ amount: -d.paid, method: d.method, type: "supplier_payment", description: `Paid ${supplier.name} (${purchaseNo})`, refType: "purchase", refId: purchaseId });
      u.create("payments", { date: pkDate(), direction: "out", amount: d.paid, method: d.method, reference: "", sourceType: "purchase", sourceId: purchaseId, sourceNo: purchaseNo, supplierId: d.supplierId });
      await u.ledger("supplier", d.supplierId, 0, d.paid, `Payment with ${purchaseNo}`, purchaseId);
    }
    if (d.receive) await receive(u, purchaseId);
    u.audit("createPurchase", purchaseId, { purchaseNo, total });
    return { id: purchaseId, purchaseNo };
  }),
  receivePurchase: h(z2.object({ id }), async (u, d) => {
    await receive(u, d.id);
    u.audit("receivePurchase", d.id);
  }),
  paySupplier: h(z2.object({ supplierId: id, amount: positive, method, reference: text }), async (u, d) => {
    const supplier = await u.need(`suppliers/${d.supplierId}`, "Supplier");
    if (d.amount > supplier.balance + 1e-3) fail(`You only owe this supplier Rs ${supplier.balance}`);
    const payId = u.create("payments", { date: pkDate(), direction: "out", amount: d.amount, method: d.method, reference: d.reference, sourceType: "supplier", sourceId: d.supplierId, sourceNo: supplier.code, supplierId: d.supplierId });
    await u.moveMoney({ amount: -d.amount, method: d.method, type: "supplier_payment", description: `Paid ${supplier.name}`, refType: "payment", refId: payId });
    await u.ledger("supplier", d.supplierId, 0, d.amount, "Payment made", payId);
    u.audit("paySupplier", d.supplierId, { amount: d.amount });
  }),
  supplierReturn: h(z2.object({ purchaseId: id, variantId: id, qty, reason: req }), async (u, d) => {
    const p = await u.need(`purchases/${d.purchaseId}`, "Purchase");
    if (p.status !== "received") fail("Only received goods can be returned");
    const items = p.items.map((i) => ({ ...i }));
    const line = items.find((i) => i.variantId === d.variantId) ?? fail("Item not on this purchase", "invalid-argument");
    if (line.returnedQty + d.qty > line.qty) fail("Return quantity exceeds purchased quantity");
    line.returnedQty += d.qty;
    const value = money(d.qty * line.unitCost);
    await moveStock(u, d.variantId, -d.qty, "supplier_return", d.reason, d.purchaseId);
    await u.ledger("supplier", p.supplierId, 0, value, `Goods returned (${p.purchaseNo})`, d.purchaseId);
    await u.update(`purchases/${d.purchaseId}`, { items, returnedValue: money(p.returnedValue + value) });
    u.audit("supplierReturn", d.purchaseId, { value, reason: d.reason });
  }),
  createReturn: h(returnSchema, makeReturn)
};

// functions/src/handlers/ops.ts
import { z as z3 } from "zod";
var h2 = (schema, handle) => ({ schema, handle });
var distanceM = (a, b, c, d) => {
  const r = Math.PI / 180;
  const x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return Math.round(12742e3 * Math.asin(Math.sqrt(x)));
};
async function ownEmployee(u, employeeId) {
  const empId = employeeId || u.actor.empId || fail("Your account is not linked to an employee profile");
  const emp = await u.need(`employees/${empId}`, "Employee");
  if (emp.status !== "active") fail("Employee is not active");
  return emp;
}
async function clock(u, d, kind) {
  const st = await u.settings();
  const forOther = !!d.employeeId && d.employeeId !== u.actor.empId;
  if (forOther && !["admin", "manager"].includes(u.actor.role)) fail("You can only mark your own attendance", "permission-denied");
  if (!forOther && st.attendanceMode === "shop" && !["admin", "manager"].includes(u.actor.role)) fail("Attendance is recorded on the shop device only", "permission-denied");
  if (forOther && st.attendanceMode === "self") fail("Employees mark their own attendance");
  const emp = await ownEmployee(u, d.employeeId);
  let geo = {};
  if (!forOther && st.geofence.enabled) {
    if (!d.location) fail("Location permission is required to mark attendance");
    const m = distanceM(d.location.lat, d.location.lng, st.geofence.lat, st.geofence.lng);
    if (m > st.geofence.radiusM) fail(`You are ${m} m away from the shop`);
    geo = { [`${kind}Verified`]: true, [`${kind}DistanceM`]: m };
  }
  const date2 = pkDate(), time2 = pkTime();
  const key = `attendance/${emp.id}_${date2}`;
  const cur = await u.get(key);
  if (kind === "in") {
    if (cur?.checkIn) fail("Already checked in today");
    const workday = st.workingDays.includes(weekday(date2));
    const late = workday ? lateMinutes(time2, emp.shiftStart || st.officeStart, st.graceMinutes) : 0;
    const proposed = lateProposal(late, st);
    u.set(key, {
      ...cur,
      employeeId: emp.id,
      employeeUid: emp.uid ?? "",
      employeeName: emp.name,
      date: date2,
      checkIn: time2,
      checkOut: "",
      status: late > 0 ? "late" : "present",
      lateMinutes: late,
      earlyMinutes: 0,
      deductionStatus: late > 0 ? "pending" : "none",
      proposedDeduction: proposed,
      approvedDeduction: 0,
      corrections: cur?.corrections ?? [],
      createdAt: now(),
      ...geo
    });
    if (late > 0) u.notify("late", "Late arrival", `${emp.name} arrived ${late} min after the grace period`, ["admin", "manager"], "/app/attendance");
    return { time: time2, lateMinutes: late };
  }
  if (!cur?.checkIn) fail("Check in first");
  if (cur.checkOut) fail("Already checked out today");
  const early = Math.max(0, minutesOf(emp.shiftEnd || st.officeEnd) - minutesOf(time2));
  u.set(key, { ...cur, checkOut: time2, earlyMinutes: early, hours: money(Math.max(0, minutesOf(time2) - minutesOf(cur.checkIn)) / 60), ...geo });
  return { time: time2, earlyMinutes: early };
}
var clockSchema = z3.object({ employeeId: id.optional(), location: z3.object({ lat: z3.number(), lng: z3.number() }).optional() });
var ops = {
  saveAlteration: h2(z3.object({
    id: id.optional(),
    customerId: z3.string().max(128).default(""),
    customerName: req,
    phone: req,
    invoiceNo: text,
    designNumber: text,
    productDetails: text,
    alterationType: req,
    measurements: text,
    instructions: text,
    workerId: z3.string().max(128).default(""),
    charges: amount,
    receivedDate: date,
    expectedDate: date
  }), async (u, d) => {
    const { id: id2, ...info } = d;
    const worker = info.workerId ? await u.need(`employees/${info.workerId}`, "Worker") : null;
    const customer = info.customerId ? await u.need(`customers/${info.customerId}`, "Customer") : null;
    const assign = { workerName: worker?.name ?? "", assignedUid: worker?.uid ?? "", customerUid: customer?.uid ?? "" };
    if (!id2) {
      const alterationNo = await u.nextNo("alteration", "ALT");
      const altId = u.create("alterations", { ...info, ...assign, alterationNo, date: info.receivedDate, status: "Received", paid: 0, deliveredDate: "", history: [{ status: "Received", at: now(), by: u.actor.name }] });
      if (customer && info.charges > 0) await u.ledger("customer", info.customerId, info.charges, 0, `Alteration ${alterationNo}`, altId);
      u.audit("saveAlteration", altId, { alterationNo });
      return { id: altId, alterationNo };
    }
    const old = await u.need(`alterations/${id2}`, "Alteration");
    if (old.status === "Cancelled" || old.status === "Delivered") fail(`A ${old.status.toLowerCase()} alteration cannot be edited`);
    if (info.customerId !== old.customerId) fail("Customer cannot be changed; cancel and create a new job");
    if (info.charges < old.paid) fail("Charges cannot be less than the amount already paid");
    const diff = money(info.charges - old.charges);
    if (customer && diff) await u.ledger("customer", info.customerId, Math.max(0, diff), Math.max(0, -diff), `Charges revised ${old.alterationNo}`, id2);
    await u.update(`alterations/${id2}`, { ...info, ...assign });
    u.audit("saveAlteration", id2, { charges: [old.charges, info.charges] });
    return { id: id2 };
  }),
  setAlterationStatus: h2(z3.object({ id, status }), async (u, d) => {
    const a = await u.need(`alterations/${d.id}`, "Alteration");
    if (u.actor.role === "tailor") {
      if (a.assignedUid !== u.actor.uid) fail("This job is not assigned to you", "permission-denied");
      if (!["Pending", "In Progress", "Completed"].includes(d.status)) fail("Tailors can set Pending, In Progress or Completed only", "permission-denied");
    }
    if (a.status === "Cancelled" || a.status === "Delivered") fail(`This job is already ${a.status.toLowerCase()}`);
    if (d.status === "Delivered" && !a.customerId && a.paid < a.charges) fail("Collect full payment from a walk-in customer before delivery");
    if (d.status === "Cancelled") {
      if (a.paid > 0) fail("Payment was already collected. Record a refund before cancelling.");
      if (a.customerId && a.charges > 0) await u.ledger("customer", a.customerId, 0, a.charges, `Cancelled ${a.alterationNo}`, d.id);
    }
    await u.update(`alterations/${d.id}`, {
      status: d.status,
      history: [...a.history, { status: d.status, at: now(), by: u.actor.name }],
      ...d.status === "Delivered" ? { deliveredDate: pkDate() } : {},
      ...d.status === "Completed" ? { completedDate: pkDate() } : {}
    });
    if (d.status === "Completed" || d.status === "Ready for Pickup") u.notify("alteration_done", `Alteration ${d.status}`, `${a.alterationNo} for ${a.customerName} (${a.phone})`, ["admin", "manager", "cashier", "salesperson"], "/app/alterations");
    u.audit("setAlterationStatus", d.id, { from: a.status, to: d.status });
  }),
  alterationPayment: h2(z3.object({ id, amount: positive, method }), async (u, d) => {
    const a = await u.need(`alterations/${d.id}`, "Alteration");
    if (a.status === "Cancelled") fail("Job is cancelled");
    if (d.amount > a.charges - a.paid + 1e-3) fail(`Only Rs ${money(a.charges - a.paid)} is due`);
    await u.update(`alterations/${d.id}`, { paid: money(a.paid + d.amount) });
    u.create("payments", { date: pkDate(), direction: "in", amount: d.amount, method: d.method, reference: "", sourceType: "alteration", sourceId: d.id, sourceNo: a.alterationNo, customerId: a.customerId, customerUid: a.customerUid ?? "" });
    await u.moveMoney({ amount: d.amount, method: d.method, type: "alteration", description: `Alteration ${a.alterationNo}`, refType: "alteration", refId: d.id });
    if (a.customerId) await u.ledger("customer", a.customerId, 0, d.amount, `Payment for ${a.alterationNo}`, d.id);
  }),
  addExpense: h2(z3.object({ name: req, category: req, amount: positive, date, method, paidTo: text, description: text, receiptUrl: z3.string().max(2e3).default("") }), async (u, d) => {
    if (d.date > pkDate()) fail("Expense date cannot be in the future", "invalid-argument");
    const expenseId = newId();
    const expenseNo = await u.nextNo("expense", "EXP");
    const txId = await u.moveMoney({ amount: -d.amount, method: d.method, type: "expense", description: `${expenseNo} ${d.name}`, refType: "expense", refId: expenseId });
    u.create("expenses", { ...d, expenseNo, status: "posted", transactionId: txId }, expenseId);
    u.audit("addExpense", expenseId, { amount: d.amount });
    return { id: expenseId };
  }),
  reverseExpense: h2(z3.object({ id, reason: req }), async (u, d) => {
    const e = await u.need(`expenses/${d.id}`, "Expense");
    if (e.status === "reversed") fail("Already reversed");
    await u.moveMoney({ amount: e.amount, method: e.method, type: "reversal", description: `Reversal of ${e.expenseNo}: ${d.reason}`, refType: "expense", refId: d.id, reversalOf: e.transactionId });
    await u.update(`financial_transactions/${e.transactionId}`, { reversed: true });
    await u.update(`expenses/${d.id}`, { status: "reversed", reversalReason: d.reason });
    u.audit("reverseExpense", d.id, { reason: d.reason });
  }),
  cashMovement: h2(z3.object({ type: z3.enum(["opening_balance", "owner_investment", "owner_withdrawal", "loan_received", "loan_repaid", "other_income"]), accountId: id, amount: positive, description: req }), async (u, d) => {
    const out = d.type === "owner_withdrawal" || d.type === "loan_repaid";
    if (d.type === "loan_received" || d.type === "loan_repaid") {
      const cur = (await u.get("balances/liabilities"))?.amount ?? 0;
      const next = money(cur + (d.type === "loan_received" ? d.amount : -d.amount));
      if (next < 0) fail(`Outstanding liability is only Rs ${cur}`);
      u.set("balances/liabilities", { amount: next });
    }
    if (d.type === "owner_investment" || d.type === "owner_withdrawal" || d.type === "opening_balance") {
      const cur = (await u.get("balances/capital"))?.amount ?? 0;
      u.set("balances/capital", { amount: money(cur + (out ? -d.amount : d.amount)) });
    }
    await u.moveMoney({ amount: out ? -d.amount : d.amount, accountId: d.accountId, type: d.type, description: d.description, refType: "manual" });
    u.audit("cashMovement", d.accountId, d);
  }),
  transfer: h2(z3.object({ from: id, to: id, amount: positive, description: text }), async (u, d) => {
    if (d.from === d.to) fail("Choose two different accounts", "invalid-argument");
    const from = await u.need(`accounts/${d.from}`, "Account");
    if (from.balance < d.amount) fail(`${from.name} only has Rs ${from.balance}`);
    const refId = newId();
    await u.moveMoney({ amount: -d.amount, accountId: d.from, type: "transfer", description: d.description || "Transfer out", refType: "transfer", refId });
    await u.moveMoney({ amount: d.amount, accountId: d.to, type: "transfer", description: d.description || "Transfer in", refType: "transfer", refId });
    u.audit("transfer", refId, d);
  }),
  reverseTransaction: h2(z3.object({ id, reason: req }), async (u, d) => {
    const t = await u.need(`financial_transactions/${d.id}`, "Transaction");
    if (t.refType !== "manual" && t.refType !== "transfer") fail("This entry belongs to a document. Reverse it from that module (return, expense, etc.).");
    if (t.reversed || t.reversalOf) fail("Already reversed");
    const group = t.refType === "transfer" ? await u.query(db().collection("financial_transactions").where("refId", "==", t.refId)) : [t];
    for (const row of group.filter((r) => !r.reversed && !r.reversalOf)) {
      await u.moveMoney({ amount: -row.amount, accountId: row.accountId, type: "reversal", description: `Reversal: ${d.reason}`, refType: row.refType, refId: row.refId, reversalOf: row.id });
      await u.update(`financial_transactions/${row.id}`, { reversed: true });
      const bucket = row.type.startsWith("loan") ? "liabilities" : row.type.startsWith("owner") || row.type === "opening_balance" ? "capital" : "";
      if (bucket) {
        const cur = (await u.get(`balances/${bucket}`))?.amount ?? 0;
        u.set(`balances/${bucket}`, { amount: money(cur - row.amount) });
      }
    }
    u.audit("reverseTransaction", d.id, { reason: d.reason });
  }),
  closeCash: h2(z3.object({ counted: amount, note: text }), async (u, d) => {
    const account = await u.need("accounts/cash");
    const date2 = pkDate();
    const today = await u.query(db().collection("financial_transactions").where("date", "==", date2));
    const cash = today.filter((t) => t.accountId === "cash");
    const received = sum(cash.filter((t) => t.amount > 0), (t) => t.amount);
    const paidOut = sum(cash.filter((t) => t.amount < 0), (t) => -t.amount);
    const difference = money(d.counted - account.balance);
    if (difference !== 0 && !d.note) fail("Explain the difference between counted and expected cash", "invalid-argument");
    u.create("cash_closings", { date: date2, opening: money(account.balance - received + paidOut), received, paidOut, expected: account.balance, counted: d.counted, difference, note: d.note });
    u.audit("closeCash", date2, { difference });
    return { expected: account.balance, difference };
  }),
  saveEmployee: h2(z3.object({
    id: id.optional(),
    name: req,
    phone: req,
    email: z3.union([email, z3.literal("")]).default(""),
    address: text,
    jobTitle: req,
    joiningDate: date,
    salary: amount,
    salaryType: z3.enum(["monthly", "weekly", "daily"]),
    shiftStart: z3.union([time, z3.literal("")]).default(""),
    shiftEnd: z3.union([time, z3.literal("")]).default(""),
    status: z3.enum(["active", "inactive"]).default("active"),
    emergencyContact: text,
    advanceInstallment: amount.default(0)
  }), async (u, d) => {
    const { id: id2, salary, salaryType, advanceInstallment, ...info } = d;
    const empId = id2 || newId();
    const old = id2 ? await u.need(`employees/${id2}`, "Employee") : null;
    const comp = await u.get(`compensation/${empId}`);
    u.set(`employees/${empId}`, { ...old ?? { createdAt: now(), uid: "", role: "", code: await u.nextNo("employee", "EMP") }, ...info, updatedAt: now() });
    u.set(`compensation/${empId}`, { employeeUid: old?.uid ?? "", salary, salaryType, advanceInstallment, advanceOutstanding: comp?.advanceOutstanding ?? 0 });
    u.audit("saveEmployee", empId, { salary: [comp?.salary ?? null, salary] });
    return { id: empId };
  }),
  checkIn: h2(clockSchema, (u, d) => clock(u, d, "in")),
  checkOut: h2(clockSchema, (u, d) => clock(u, d, "out")),
  markAttendance: h2(z3.object({ employeeId: id, date, status: z3.enum(["present", "late", "absent", "leave", "holiday"]), checkIn: z3.union([time, z3.literal("")]).default(""), checkOut: z3.union([time, z3.literal("")]).default(""), reason: req }), async (u, d) => {
    if (d.date > pkDate()) fail("Cannot mark a future date", "invalid-argument");
    const emp = await u.need(`employees/${d.employeeId}`, "Employee");
    if (emp.uid === u.actor.uid && u.actor.role !== "admin") fail("You cannot correct your own attendance", "permission-denied");
    const st = await u.settings();
    const key = `attendance/${d.employeeId}_${d.date}`;
    const cur = await u.get(key);
    if (cur?.payrollId) fail("This day is already included in an approved payroll");
    const worked = d.status === "present" || d.status === "late";
    const late = worked && d.checkIn ? lateMinutes(d.checkIn, emp.shiftStart || st.officeStart, st.graceMinutes) : 0;
    const status2 = worked && late > 0 ? "late" : d.status;
    const proposed = status2 === "absent" ? st.absenceDeductionPerDay : lateProposal(late, st);
    const { corrections = [], ...before } = cur ?? {};
    u.set(key, {
      employeeId: emp.id,
      employeeUid: emp.uid ?? "",
      employeeName: emp.name,
      date: d.date,
      checkIn: worked ? d.checkIn : "",
      checkOut: worked ? d.checkOut : "",
      status: status2,
      lateMinutes: late,
      earlyMinutes: worked && d.checkOut ? Math.max(0, minutesOf(emp.shiftEnd || st.officeEnd) - minutesOf(d.checkOut)) : 0,
      deductionStatus: status2 === "late" || status2 === "absent" ? "pending" : "none",
      proposedDeduction: proposed,
      approvedDeduction: 0,
      createdAt: cur?.createdAt ?? now(),
      corrections: [...corrections, { at: now(), by: u.actor.name, reason: d.reason, before: { status: before.status ?? null, checkIn: before.checkIn ?? null, checkOut: before.checkOut ?? null, approvedDeduction: before.approvedDeduction ?? null } }]
    });
    u.audit("markAttendance", key, { status: status2, reason: d.reason });
  }),
  decideDeduction: h2(z3.object({ id, approve: z3.boolean(), amount: amount.default(0), reason: req }), async (u, d) => {
    const a = await u.need(`attendance/${d.id}`, "Attendance");
    if (a.payrollId) fail("Already included in an approved payroll");
    if (a.status !== "late" && a.status !== "absent") fail("No deduction applies to this record");
    await u.update(`attendance/${d.id}`, {
      deductionStatus: d.approve ? "approved" : "waived",
      approvedDeduction: d.approve ? d.amount : 0,
      corrections: [...a.corrections ?? [], { at: now(), by: u.actor.name, reason: d.reason, before: { deductionStatus: a.deductionStatus, approvedDeduction: a.approvedDeduction } }]
    });
    u.audit("decideDeduction", d.id, { approve: d.approve, amount: d.amount, reason: d.reason });
  }),
  requestLeave: h2(z3.object({ from: date, to: date, type: z3.enum(["casual", "sick", "annual", "unpaid"]), reason: req }), async (u, d) => {
    if (d.to < d.from || d.to > addDays(d.from, 60)) fail("Choose a valid date range (max 60 days)", "invalid-argument");
    const emp = await ownEmployee(u);
    u.create("leave_requests", { ...d, date: pkDate(), employeeId: emp.id, employeeUid: emp.uid, employeeName: emp.name, status: "pending" });
    u.notify("leave", "Leave request", `${emp.name}: ${d.from} to ${d.to}`, ["admin", "manager"], "/app/attendance");
  }),
  decideLeave: h2(z3.object({ id, approve: z3.boolean() }), async (u, d) => {
    const leave = await u.need(`leave_requests/${d.id}`, "Leave request");
    if (leave.status !== "pending") fail("Already decided");
    if (leave.employeeUid === u.actor.uid && u.actor.role !== "admin") fail("You cannot approve your own leave", "permission-denied");
    await u.update(`leave_requests/${d.id}`, { status: d.approve ? "approved" : "rejected", decidedBy: u.actor.name });
    if (d.approve) {
      const st = await u.settings();
      for (let day = leave.from; day <= leave.to; day = addDays(day, 1)) {
        const key = `attendance/${leave.employeeId}_${day}`;
        if (!st.workingDays.includes(weekday(day)) || await u.get(key)) continue;
        u.set(key, { employeeId: leave.employeeId, employeeUid: leave.employeeUid, employeeName: leave.employeeName, date: day, status: "leave", leaveType: leave.type, checkIn: "", checkOut: "", lateMinutes: 0, earlyMinutes: 0, deductionStatus: "none", proposedDeduction: 0, approvedDeduction: 0, corrections: [], createdAt: now() });
      }
    }
    u.audit("decideLeave", d.id, { approve: d.approve });
  }),
  addAdvance: h2(z3.object({ employeeId: id, amount: positive, method, note: text }), async (u, d) => {
    const emp = await u.need(`employees/${d.employeeId}`, "Employee");
    const comp = await u.need(`compensation/${d.employeeId}`);
    const advId = u.create("salary_advances", { date: pkDate(), employeeId: emp.id, employeeUid: emp.uid, employeeName: emp.name, amount: d.amount, method: d.method, note: d.note });
    await u.update(`compensation/${d.employeeId}`, { advanceOutstanding: money(comp.advanceOutstanding + d.amount) });
    await u.moveMoney({ amount: -d.amount, method: d.method, type: "salary_advance", description: `Advance to ${emp.name}`, refType: "advance", refId: advId });
    u.audit("addAdvance", advId, { amount: d.amount });
  }),
  addAdjustment: h2(z3.object({ employeeId: id, month: z3.string().regex(/^\d{4}-\d{2}$/), type: z3.enum(["bonus", "overtime", "deduction"]), amount: positive, reason: req }), async (u, d) => {
    const emp = await u.need(`employees/${d.employeeId}`, "Employee");
    u.create("salary_adjustments", { ...d, date: pkDate(), employeeUid: emp.uid, employeeName: emp.name, payrollId: "" });
    u.audit("addAdjustment", d.employeeId, d);
  }),
  generatePayroll: h2(z3.object({ employeeId: id, from: date, to: date }), async (u, d) => {
    if (d.to < d.from) fail("Invalid period", "invalid-argument");
    const emp = await u.need(`employees/${d.employeeId}`, "Employee");
    const comp = await u.need(`compensation/${d.employeeId}`);
    const existing = await u.query(db().collection("payroll").where("employeeId", "==", d.employeeId));
    const clash = existing.find((p) => p.from <= d.to && p.to >= d.from);
    if (clash) fail(`Payroll already exists for ${clash.from} to ${clash.to}`, "already-exists");
    const attendance = (await u.query(db().collection("attendance").where("employeeId", "==", d.employeeId))).filter((a) => a.date >= d.from && a.date <= d.to);
    const adjustments = (await u.query(db().collection("salary_adjustments").where("employeeId", "==", d.employeeId))).filter((a) => !a.payrollId && a.month >= d.from.slice(0, 7) && a.month <= d.to.slice(0, 7));
    const approved = attendance.filter((a) => a.deductionStatus === "approved");
    const input = {
      salaryType: comp.salaryType,
      salary: comp.salary,
      daysPresent: attendance.filter((a) => a.status === "present" || a.status === "late").length,
      bonus: sum(adjustments.filter((a) => a.type === "bonus"), (a) => a.amount),
      overtime: sum(adjustments.filter((a) => a.type === "overtime"), (a) => a.amount),
      lateDeduction: sum(approved.filter((a) => a.status === "late"), (a) => a.approvedDeduction),
      absenceDeduction: sum(approved.filter((a) => a.status === "absent"), (a) => a.approvedDeduction),
      otherDeduction: sum(adjustments.filter((a) => a.type === "deduction"), (a) => a.amount),
      advanceOutstanding: comp.advanceOutstanding,
      installment: comp.advanceInstallment
    };
    const payrollId = `${d.employeeId}_${d.from}_${d.to}`;
    u.create("payroll", {
      ...d,
      date: pkDate(),
      employeeUid: emp.uid,
      employeeName: emp.name,
      employeeCode: emp.code,
      jobTitle: emp.jobTitle,
      ...input,
      ...computePayroll(input),
      lateCount: attendance.filter((a) => a.status === "late").length,
      pendingDeductions: attendance.filter((a) => a.deductionStatus === "pending").length,
      paid: 0,
      status: "draft",
      adjustmentIds: adjustments.map((a) => a.id),
      attendanceIds: approved.map((a) => a.id)
    }, payrollId);
    for (const a of adjustments) await u.update(`salary_adjustments/${a.id}`, { payrollId });
    u.notify("payroll_approval", "Payroll waiting for approval", `${emp.name}: ${d.from} to ${d.to}`, ["admin"], "/app/salaries");
    u.audit("generatePayroll", payrollId);
    return { id: payrollId };
  }),
  discardPayroll: h2(z3.object({ id }), async (u, d) => {
    const p = await u.need(`payroll/${d.id}`, "Payroll");
    if (p.status !== "draft") fail("Only draft payroll can be discarded");
    for (const adj of p.adjustmentIds) await u.update(`salary_adjustments/${adj}`, { payrollId: "" });
    u.audit("discardPayroll", d.id, { net: p.net });
    u.set(`payroll/${d.id}`, { ...p, status: "discarded", from: "", to: "", discardedFrom: p.from, discardedTo: p.to });
  }),
  approvePayroll: h2(z3.object({ id }), async (u, d) => {
    const p = await u.need(`payroll/${d.id}`, "Payroll");
    if (p.status !== "draft") fail("Payroll is not a draft");
    const comp = await u.need(`compensation/${p.employeeId}`);
    if (p.advanceRecovery > comp.advanceOutstanding) fail("Advance balance changed. Discard and generate again.");
    await u.update(`compensation/${p.employeeId}`, { advanceOutstanding: money(comp.advanceOutstanding - p.advanceRecovery) });
    for (const a of p.attendanceIds) await u.update(`attendance/${a}`, { payrollId: d.id });
    await u.update(`payroll/${d.id}`, { status: p.net === 0 ? "paid" : "approved", approvedOn: pkDate(), approvedBy: u.actor.name });
    u.audit("approvePayroll", d.id, { net: p.net });
  }),
  paySalary: h2(z3.object({ id, amount: positive, method }), async (u, d) => {
    const p = await u.need(`payroll/${d.id}`, "Payroll");
    if (p.status !== "approved" && p.status !== "partial") fail("Approve the payroll before paying");
    if (d.amount > p.net - p.paid + 1e-3) fail(`Only Rs ${money(p.net - p.paid)} is pending`);
    const paid = money(p.paid + d.amount);
    const payId = u.create("salary_payments", { date: pkDate(), payrollId: d.id, employeeId: p.employeeId, employeeUid: p.employeeUid, employeeName: p.employeeName, amount: d.amount, method: d.method });
    await u.moveMoney({ amount: -d.amount, method: d.method, type: "salary", description: `Salary ${p.employeeName} (${p.from} to ${p.to})`, refType: "salary", refId: payId });
    await u.update(`payroll/${d.id}`, { paid, status: paid >= p.net ? "paid" : "partial" });
    u.audit("paySalary", d.id, { amount: d.amount });
  })
};

// shared/templates.ts
var TEMPLATE_KEYS = ["clothing", "mobile", "water"];
var TEMPLATES = {
  clothing: {
    label: "Clothing store",
    accent: "#c9a24b",
    tagline: "For clothing shops in Pakistan",
    headline: "Every suit, every rupee, accounted for.",
    categories: CATEGORIES,
    expenseCategories: EXPENSE_CATEGORIES,
    variant: ["Color", "Size"],
    jobs: "Alterations",
    productsMenu: "Products & Designs"
  },
  mobile: {
    label: "Mobile phone shop",
    accent: "#3b82f6",
    tagline: "Mobile phones, accessories and repairs",
    headline: "Every handset, every repair, accounted for.",
    categories: ["Smartphones", "Keypad Phones", "Tablets", "Used Phones", "Chargers & Cables", "Handsfree & Earbuds", "Covers & Protectors", "Power Banks", "SIM & Memory Cards", "Spare Parts"],
    expenseCategories: EXPENSE_CATEGORIES.map((c) => c === "Alteration Work" ? "Repair Parts" : c),
    variant: ["Color", "Storage / Model"],
    jobs: "Repairs",
    productsMenu: "Products & Models"
  },
  water: {
    label: "Water filter shop",
    accent: "#14b8a6",
    tagline: "Water filters, installation and service",
    headline: "Every filter, every service visit, accounted for.",
    categories: ["RO Plants", "Domestic Filters", "Commercial Plants", "Filter Cartridges", "Membranes", "UV Systems", "Dispensers", "Pumps & Motors", "Fittings & Pipes", "Spare Parts"],
    expenseCategories: EXPENSE_CATEGORIES.map((c) => c === "Alteration Work" ? "Installation & Service" : c),
    variant: ["Type", "Capacity / Stages"],
    jobs: "Installation & Service",
    productsMenu: "Products & Models"
  }
};
var SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
var OWNER_EMAIL = "muhammadumera104@gmail.com";

// functions/src/index.ts
var serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT;
initializeApp(serviceAccount ? { credential: cert(JSON.parse(serviceAccount)) } : void 0);
setGlobalOptions({ region: "asia-south1", maxInstances: 10 });
var ADMIN_EMAIL = (process.env.ADMIN_EMAIL || OWNER_EMAIL).toLowerCase();
var ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === "true";
var handlers = { ...trade, ...ops };
async function setRole(uid, role, extra = {}) {
  if (!siteId()) await getAuth().setCustomUserClaims(uid, { role, ...extra });
}
var membership = (uid) => getFirestore2().doc(`memberships/${uid}`);
var join = (uid) => membership(uid).set({ sites: FieldValue.arrayUnion(siteId() || "_main") }, { merge: true });
async function inUse(uid) {
  return (await membership(uid).get()).exists || (await getFirestore2().doc(`users/${uid}`).get()).exists;
}
async function ensureAuthUser(email2, displayName) {
  try {
    return { user: await getAuth().getUserByEmail(email2), created: false };
  } catch (e) {
    if (e.code !== "auth/user-not-found") throw e;
    return { user: await getAuth().createUser({ email: email2, displayName }), created: true };
  }
}
async function lockUnverified(user) {
  if (user.emailVerified || await inUse(user.uid)) return;
  await getAuth().updateUser(user.uid, { password: randomBytes(32).toString("base64url") });
  await getAuth().revokeRefreshTokens(user.uid);
}
var accountActions = {
  createStaffUser: {
    schema: z4.object({ employeeId: id, email, role: staffRole }),
    async handle(actor, d) {
      const emp = (await db().doc(`employees/${d.employeeId}`).get()).data() ?? fail("Employee not found", "not-found");
      if (emp.uid) fail("This employee already has a login");
      const { user } = await ensureAuthUser(d.email, emp.name);
      const profile = (await db().doc(`users/${user.uid}`).get()).data();
      if (profile) fail("This email already has an account", "already-exists");
      await lockUnverified(user);
      await setRole(user.uid, d.role, { empId: d.employeeId });
      await join(user.uid);
      await run(actor, async (u) => {
        u.set(`users/${user.uid}`, { email: d.email, name: emp.name, role: d.role, empId: d.employeeId, active: true, createdAt: now() });
        await u.update(`employees/${d.employeeId}`, { uid: user.uid, email: d.email, role: d.role });
        await u.update(`compensation/${d.employeeId}`, { employeeUid: user.uid });
        u.audit("createStaffUser", user.uid, { role: d.role, email: d.email });
      });
      for (const col of ["attendance", "leave_requests", "payroll", "salary_payments", "salary_advances", "salary_adjustments"]) {
        const rows = await db().collection(col).where("employeeId", "==", d.employeeId).get();
        await Promise.all(rows.docs.map((r) => r.ref.update({ employeeUid: user.uid })));
      }
      const jobs = await db().collection("alterations").where("workerId", "==", d.employeeId).get();
      await Promise.all(jobs.docs.map((r) => r.ref.update({ assignedUid: user.uid })));
      return { uid: user.uid, email: d.email };
    }
  },
  inviteCustomer: {
    schema: z4.object({ customerId: id, email }),
    async handle(actor, d) {
      const customer = (await db().doc(`customers/${d.customerId}`).get()).data() ?? fail("Customer not found", "not-found");
      if (customer.uid) fail("This customer already has a login");
      const { user } = await ensureAuthUser(d.email, customer.name);
      if ((await db().doc(`users/${user.uid}`).get()).exists) fail("This email already has an account", "already-exists");
      await lockUnverified(user);
      await setRole(user.uid, "customer", { customerId: d.customerId });
      await join(user.uid);
      await run(actor, async (u) => {
        u.set(`users/${user.uid}`, { email: d.email, name: customer.name, role: "customer", customerId: d.customerId, active: true, createdAt: now() });
        await u.update(`customers/${d.customerId}`, { uid: user.uid, email: d.email });
        u.audit("inviteCustomer", d.customerId);
      });
      for (const [col, field] of [["sales", "customerUid"], ["payments", "customerUid"], ["returns", "customerUid"], ["alterations", "customerUid"], ["ledger_entries", "partyUid"]]) {
        const rows = await db().collection(col).where(col === "ledger_entries" ? "partyId" : "customerId", "==", d.customerId).get();
        await Promise.all(rows.docs.map((r) => r.ref.update({ [field]: user.uid })));
      }
      return { email: d.email };
    }
  },
  setUserRole: {
    schema: z4.object({ uid: id, role: staffRole }),
    async handle(actor, d) {
      if (d.uid === actor.uid) fail("You cannot change your own role");
      const ref = db().doc(`users/${d.uid}`);
      const profile = (await ref.get()).data() ?? fail("User not found", "not-found");
      if (profile.role === "customer") fail("Customer accounts cannot be turned into staff accounts");
      await setRole(d.uid, d.role, profile.empId ? { empId: profile.empId } : {});
      await ref.update({ role: d.role });
      if (profile.empId) await db().doc(`employees/${profile.empId}`).update({ role: d.role });
      await run(actor, async (u) => u.audit("setUserRole", d.uid, { from: profile.role, to: d.role }));
    }
  },
  setUserActive: {
    schema: z4.object({ uid: id, active: z4.boolean() }),
    async handle(actor, d) {
      if (d.uid === actor.uid) fail("You cannot deactivate yourself");
      if (d.active && !siteId()) await getAuth().updateUser(d.uid, { disabled: false });
      await db().doc(`users/${d.uid}`).update({ active: d.active });
      await run(actor, async (u) => u.audit("setUserActive", d.uid, { active: d.active }));
    }
  },
  saveSettings: {
    schema: z4.object({
      shopName: req,
      phone: text,
      address: text,
      invoiceFooter: text,
      categories: z4.array(req).min(1).max(60),
      expenseCategories: z4.array(req).min(1).max(60),
      taxPercent: z4.coerce.number().min(0).max(50),
      maxStaffDiscountPercent: z4.coerce.number().min(0).max(100),
      allowNegativeStock: z4.boolean(),
      loyaltyPer100: z4.coerce.number().min(0).max(100),
      loyaltyValue: z4.coerce.number().min(0).max(1e3),
      officeStart: time,
      officeEnd: time,
      graceMinutes: z4.coerce.number().int().min(0).max(240),
      workingDays: z4.array(z4.number().int().min(0).max(6)).max(7),
      latePolicy: z4.enum(["manual", "fixed", "perMinute"]),
      lateFixedAmount: amount,
      latePerMinute: amount,
      absenceDeductionPerDay: amount,
      attendanceMode: z4.enum(["self", "shop", "both"]),
      geofence: z4.object({ enabled: z4.boolean(), lat: z4.coerce.number().min(-90).max(90), lng: z4.coerce.number().min(-180).max(180), radiusM: z4.coerce.number().min(20).max(5e3) }),
      salaryDay: z4.coerce.number().int().min(1).max(28)
    }),
    async handle(actor, d) {
      await run(actor, async (u) => {
        u.set("settings/business", { ...d, updatedAt: now() });
        u.audit("saveSettings", "business");
      });
    }
  },
  saveAccount: {
    schema: z4.object({ id: id.optional(), name: req, type: z4.enum(["cash", "bank", "wallet"]) }),
    async handle(actor, d) {
      await run(actor, async (u) => {
        if (d.id) await u.update(`accounts/${d.id}`, { name: d.name, type: d.type });
        else u.create("accounts", { name: d.name, type: d.type, balance: 0 });
        u.audit("saveAccount", d.id ?? d.name);
      });
    }
  },
  markRead: {
    schema: z4.object({ ids: z4.array(id).max(200) }),
    async handle(actor, d) {
      await Promise.all(d.ids.map(async (i) => {
        const ref = db().doc(`notifications/${i}`);
        const n = (await ref.get()).data();
        if (n?.audience.includes(actor.role)) await ref.update({ readBy: FieldValue.arrayUnion(actor.uid) });
      }));
    }
  },
  exportBackup: {
    schema: z4.object({}),
    async handle(actor) {
      const data = {};
      let documents = 0;
      for (const col of await db().listCollections()) {
        if (["idempotency", "tenants", "memberships"].includes(col.id)) continue;
        const snap = await col.get();
        documents += snap.size;
        data[col.id] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      }
      const exportedAt = now();
      await db().doc("settings/backup").set({ lastExportAt: exportedAt, documents, by: actor.name });
      await run(actor, async (u) => u.audit("exportBackup", "database", { documents }));
      return { exportedAt, documents, data };
    }
  }
};
function requirePlatform(actor, email2, verified) {
  if (siteId() || actor.role !== "admin" || !verified || email2.toLowerCase() !== ADMIN_EMAIL) throw new HttpsError2("permission-denied", "Only the platform owner can manage websites");
}
var platformActions = {
  createSite: {
    schema: z4.object({
      slug: z4.string().trim().toLowerCase().regex(SLUG, "use 3-40 small letters, numbers or dashes"),
      template: z4.enum(TEMPLATE_KEYS),
      shopName: req,
      ownerName: req,
      ownerEmail: email,
      phone: text,
      address: text,
      tagline: text
    }),
    async handle(actor, d) {
      const fs = getFirestore2();
      const template = TEMPLATES[d.template];
      const ownerEmail = d.ownerEmail.toLowerCase();
      const publicRef = fs.doc(`sites/${d.slug}`);
      await fs.runTransaction(async (tx) => {
        if ((await tx.get(publicRef)).exists) fail("This web address is already taken", "already-exists");
        const createdAt = now();
        tx.set(publicRef, { shopName: d.shopName, template: d.template, tagline: d.tagline, phone: d.phone, address: d.address, active: true, createdAt });
        tx.set(fs.doc(`site_owners/${d.slug}`), { ownerEmail, ownerName: d.ownerName, createdAt });
        tx.set(fs.doc(`tenants/${d.slug}/settings/business`), { ...DEFAULT_SETTINGS, shopName: d.shopName, phone: d.phone, address: d.address, categories: template.categories, expenseCategories: template.expenseCategories });
        for (const a of DEFAULT_ACCOUNTS) tx.set(fs.doc(`tenants/${d.slug}/accounts/${a.id}`), { name: a.name, type: a.type, balance: 0, createdAt });
      });
      const { user } = await ensureAuthUser(ownerEmail, d.ownerName);
      await lockUnverified(user);
      await inTenant(d.slug, () => join(user.uid));
      await run(actor, async (u) => u.audit("createSite", d.slug, { template: d.template }));
      return { slug: d.slug };
    }
  },
  setSiteActive: {
    schema: z4.object({ slug: z4.string().regex(SLUG), active: z4.boolean() }),
    async handle(actor, d) {
      await getFirestore2().doc(`sites/${d.slug}`).update({ active: d.active });
      await run(actor, async (u) => u.audit("setSiteActive", d.slug, { active: d.active }));
    }
  }
};
async function forSite(request, fn) {
  const { site = "", ...data } = request.data ?? {};
  if (site === "") return inTenant("", () => fn(data));
  if (typeof site !== "string" || !SLUG.test(site)) throw new HttpsError2("invalid-argument", "Unknown website");
  const found = (await getFirestore2().doc(`sites/${site}`).get()).data();
  if (!found) throw new HttpsError2("not-found", "This website does not exist");
  if (!found.active) throw new HttpsError2("permission-denied", "This website is switched off");
  return inTenant(site, () => fn(data));
}
function requireAuth(request) {
  if (ENFORCE_APP_CHECK && !request.app) throw new HttpsError2("failed-precondition", "App verification failed");
  if (!request.auth) throw new HttpsError2("unauthenticated", "Please sign in");
  return request.auth;
}
function parse(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpsError2("invalid-argument", `${issue.path.join(".") || "input"}: ${issue.message}`);
  }
  return result.data;
}
var erp = onCall({ enforceAppCheck: ENFORCE_APP_CHECK, cors: true, timeoutSeconds: 120 }, async (request) => {
  const auth = requireAuth(request);
  return forSite(request, async (body) => {
    const { action, data, requestId } = parse(z4.object({ action: z4.string(), data: z4.unknown(), requestId: z4.string().regex(/^[\w-]{8,64}$/) }), body);
    const profile = (await db().doc(`users/${auth.uid}`).get()).data();
    if (!profile || !profile.active) throw new HttpsError2("permission-denied", "Your account is not active");
    const actor = { uid: auth.uid, role: profile.role, name: profile.name, empId: profile.empId, customerId: profile.customerId };
    if (Object.hasOwn(platformActions, action)) {
      requirePlatform(actor, String(auth.token.email ?? ""), auth.token.email_verified === true);
      return platformActions[action].handle(actor, parse(platformActions[action].schema, data));
    }
    if (!Object.hasOwn(ACTIONS, action) || !ACTIONS[action].includes(actor.role)) throw new HttpsError2("permission-denied", "You do not have permission for this action");
    try {
      if (Object.hasOwn(accountActions, action)) return await accountActions[action].handle(actor, parse(accountActions[action].schema, data));
      const handler2 = handlers[action];
      const input = parse(handler2.schema, data);
      return await run(actor, async (u) => {
        const key = `idempotency/${actor.uid}_${requestId}`;
        const done = await u.get(key);
        if (done) {
          if (done.action !== action) fail("Request id reused", "invalid-argument");
          return done.result;
        }
        const result = await handler2.handle(u, input) ?? { ok: true };
        u.set(key, { action, result, createdAt: now() });
        return result;
      });
    } catch (e) {
      if (e instanceof HttpsError2) throw e;
      console.error(action, e);
      throw new HttpsError2("internal", "Something went wrong. Please try again.");
    }
  });
});
var session = onCall({ enforceAppCheck: ENFORCE_APP_CHECK, cors: true }, async (request) => {
  const auth = requireAuth(request);
  return forSite(request, async (body) => {
    const input = parse(z4.object({ name: z4.string().trim().max(100).default(""), phone: z4.string().trim().max(30).default("") }), body);
    const user = await getAuth().getUser(auth.uid);
    const ref = db().doc(`users/${auth.uid}`);
    const existing = (await ref.get()).data();
    const email2 = (user.email ?? "").toLowerCase();
    const site = siteId();
    const isOwner = email2 === (site ? (await getFirestore2().doc(`site_owners/${site}`).get()).data()?.ownerEmail : ADMIN_EMAIL);
    if (isOwner && existing?.role !== "admin") {
      if (!user.emailVerified) return { status: "verify_email" };
      await setRole(auth.uid, "admin");
      await join(auth.uid);
      await ref.set({ email: email2, name: existing?.name ?? user.displayName ?? "Shop Owner", role: "admin", active: true, createdAt: existing?.createdAt ?? now() });
      const batch = db().batch();
      for (const a of DEFAULT_ACCOUNTS) {
        const accountRef = db().doc(`accounts/${a.id}`);
        if (!(await accountRef.get()).exists) batch.set(accountRef, { name: a.name, type: a.type, balance: 0, createdAt: now() });
      }
      if (!(await db().doc("settings/business").get()).exists) batch.set(db().doc("settings/business"), DEFAULT_SETTINGS);
      batch.set(db().collection("audit_logs").doc(), { action: "bootstrapAdmin", target: auth.uid, details: {}, createdAt: now(), date: pkDate(), createdBy: auth.uid, createdByName: "system", role: "admin" });
      await batch.commit();
      return { status: "ready", role: "admin", refresh: true };
    }
    if (existing) {
      if (!existing.active) throw new HttpsError2("permission-denied", "Your account has been deactivated");
      if (!site && user.customClaims?.role !== existing.role) {
        await setRole(auth.uid, existing.role, existing.empId ? { empId: existing.empId } : existing.customerId ? { customerId: existing.customerId } : {});
        return { status: "ready", role: existing.role, refresh: true };
      }
      return { status: "ready", role: existing.role };
    }
    const name = input.name || user.displayName || email2.split("@")[0];
    const customerId = auth.uid;
    await run({ uid: auth.uid, role: "customer", name }, async (u) => {
      if (await u.get(`users/${auth.uid}`)) return;
      u.create("customers", { name, phone: input.phone, whatsapp: input.phone, email: email2, address: "", notes: "", discountPercent: 0, measurements: "", code: await u.nextNo("customer", "CUS"), registeredOn: pkDate(), balance: 0, totalPurchases: 0, totalPaid: 0, totalReturns: 0, storeCredit: 0, loyaltyPoints: 0, visits: 0, uid: auth.uid }, customerId);
      u.set(`users/${auth.uid}`, { email: email2, name, role: "customer", customerId, active: true, createdAt: now() });
    });
    await setRole(auth.uid, "customer", { customerId });
    await join(auth.uid);
    return { status: "ready", role: "customer", refresh: true };
  });
});
var updateMyProfile = onCall({ enforceAppCheck: ENFORCE_APP_CHECK, cors: true }, async (request) => {
  const auth = requireAuth(request);
  return forSite(request, async (body) => {
    const d = parse(z4.object({ name: req, phone: text, whatsapp: text, address: text }), body);
    const profile = (await db().doc(`users/${auth.uid}`).get()).data();
    if (!profile?.active || profile.role !== "customer") throw new HttpsError2("permission-denied", "Not allowed");
    await db().doc(`customers/${profile.customerId}`).update({ ...d, updatedAt: now() });
    await db().doc(`users/${auth.uid}`).update({ name: d.name });
    return { ok: true };
  });
});
var dailyClosing = onSchedule({ schedule: "55 23 * * *", timeZone: "Asia/Karachi" }, () => closeDay(pkDate()));
async function closeDay(date2) {
  const sites = await getFirestore2().collection("sites").where("active", "==", true).get();
  for (const site of ["", ...sites.docs.map((d) => d.id)]) await inTenant(site, () => closeSiteDay(date2));
}
async function closeSiteDay(date2) {
  const get = async (col) => (await db().collection(col).where("date", "==", date2).get()).docs.map((d) => d.data());
  const [sales, expenses, returns, txs] = await Promise.all([get("sales"), get("expenses"), get("returns"), get("financial_transactions")]);
  await db().doc(`daily_closings/${date2}`).set({
    date: date2,
    invoices: sales.length,
    sales: sum(sales, (x) => x.total),
    expenses: sum(expenses.filter((e) => e.status !== "reversed"), (x) => x.amount),
    returns: sum(returns, (x) => x.value),
    moneyIn: sum(txs.filter((t) => t.amount > 0 && t.type !== "transfer"), (x) => x.amount),
    moneyOut: money(-sum(txs.filter((t) => t.amount < 0 && t.type !== "transfer"), (x) => x.amount)),
    createdAt: now()
  });
  const alterations = (await db().collection("alterations").where("status", "in", ["Received", "Pending", "In Progress"]).get()).docs.map((d) => d.data());
  const overdue = alterations.filter((a) => a.expectedDate < date2);
  const settings = (await db().doc("settings/business").get()).data() ?? DEFAULT_SETTINGS;
  const notify = (id2, title, body, link) => db().doc(`notifications/${id2}`).set({ type: id2.split("_")[0], title, body, link, audience: ["admin", "manager"], readBy: [], createdAt: now(), date: date2 });
  if (overdue.length) await notify(`overdue_${date2}`, "Overdue alterations", `${overdue.length} alteration(s) are past the expected delivery date`, "/app/alterations");
  if (Number(date2.slice(8)) === settings.salaryDay) await notify(`salary_${date2}`, "Salaries due", "Generate and approve this period\u2019s payroll", "/app/salaries");
}

// server/vercel.ts
var uploadSignature = {
  async run(request) {
    return forSite(request, async (data) => {
      const { auth } = request;
      const kind = data?.folder;
      if (kind !== "products" && kind !== "receipts") throw new HttpsError3("invalid-argument", "Unknown upload type");
      const profile = (await db().doc(`users/${auth.uid}`).get()).data();
      if (!profile?.active || !can(profile.role, kind === "products" ? "saveProduct" : "addExpense")) throw new HttpsError3("permission-denied", "You do not have permission to upload this");
      const [cloudName, apiKey, secret] = ["CLOUD_NAME", "API_KEY", "API_SECRET"].map((k) => (process.env[`CLOUDINARY_${k}`] ?? "").replace(/^[\s"']+|[\s"']+$/g, ""));
      if (!cloudName || !apiKey || !secret) throw new HttpsError3("failed-precondition", "Image uploads are not configured yet");
      const params = { allowed_formats: "jpg,jpeg,png,webp,pdf", folder: siteId() ? `erp/${siteId()}/${kind}` : `erp/${kind}`, timestamp: String(Math.floor(Date.now() / 1e3)) };
      const signature = createHash("sha1").update(Object.entries(params).map(([k, v]) => `${k}=${v}`).join("&") + secret).digest("hex");
      return { cloudName, fields: { ...params, api_key: apiKey, signature } };
    });
  }
};
var functions = { erp, session, updateMyProfile, uploadSignature };
var STATUS = { "invalid-argument": 400, unauthenticated: 401, "permission-denied": 403, "not-found": 404, "already-exists": 409, "failed-precondition": 412, internal: 500 };
async function handler(req2, res) {
  res.setHeader("Cache-Control", "no-store");
  const send = (status2, body) => res.status(status2).json(body);
  const bearer = String(req2.headers.authorization ?? "").replace(/^Bearer /, "");
  try {
    if (req2.method === "GET") {
      if (!process.env.CRON_SECRET || bearer !== process.env.CRON_SECRET) return send(401, { error: { code: "unauthenticated", message: "Not allowed" } });
      await closeDay(addDays(pkDate(), -1));
      return send(200, { result: "closed" });
    }
    if (req2.method !== "POST") return send(405, { error: { code: "invalid-argument", message: "POST only" } });
    const { name, data } = req2.body ?? {};
    if (!Object.hasOwn(functions, name)) throw new HttpsError3("not-found", "Unknown function");
    const token = bearer ? await getAuth2().verifyIdToken(bearer, true).catch(() => null) : null;
    if (!token) throw new HttpsError3("unauthenticated", "Please sign in");
    return send(200, { result: await functions[name].run({ auth: { uid: token.uid, token }, data }) ?? null });
  } catch (e) {
    if (e instanceof HttpsError3) return send(STATUS[e.code] ?? 500, { error: { code: e.code, message: e.message } });
    console.error(e);
    return send(500, { error: { code: "internal", message: "Something went wrong. Please try again." } });
  }
}
export {
  handler as default
};
