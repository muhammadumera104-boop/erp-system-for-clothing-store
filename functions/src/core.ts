import { AsyncLocalStorage } from 'node:async_hooks';
import { getFirestore, type Transaction, type Query } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { DEFAULT_SETTINGS, METHOD_ACCOUNT, money, pkDate, type PaymentMethod, type Role, type Settings } from '../../shared/domain';

export type Doc = Record<string, any>;
export interface Actor { uid: string; role: Role; name: string; empId?: string; customerId?: string }

/** Which website a request is for. Empty = the original shop, whose records stay at the top level. */
const tenant = new AsyncLocalStorage<string>();
export const inTenant = <T>(site: string, fn: () => T): T => tenant.run(site, fn);
export const siteId = () => tenant.getStore() ?? '';

/** Every business read and write goes through here, so one website can never reach another's records. */
export const db = () => {
  const fs = getFirestore();
  const site = siteId();
  const at = (path: string) => (site ? `tenants/${site}/${path}` : path);
  return {
    doc: (path: string) => fs.doc(at(path)),
    collection: (name: string) => fs.collection(at(name)),
    listCollections: () => (site ? fs.doc(`tenants/${site}`).listCollections() : fs.listCollections()),
    batch: () => fs.batch(),
    runTransaction: <T>(fn: (tx: Transaction) => Promise<T>) => fs.runTransaction(fn),
  };
};
export const fail = (message: string, code: 'failed-precondition' | 'invalid-argument' | 'not-found' | 'permission-denied' | 'already-exists' = 'failed-precondition'): never => {
  throw new HttpsError(code, message);
};
export const now = () => new Date().toISOString();
export const newId = () => db().collection('_').doc().id;

/**
 * Unit of work over one Firestore transaction. Writes are buffered until the end,
 * so handlers can freely mix reads and writes and still read their own changes.
 */
export class Unit {
  private cache = new Map<string, Doc | null>();
  private dirty = new Set<string>();
  constructor(private tx: Transaction, public actor: Actor) {}

  async get(path: string): Promise<Doc | null> {
    if (!this.cache.has(path)) {
      const snap = await this.tx.get(db().doc(path));
      this.cache.set(path, snap.exists ? { ...snap.data()!, id: snap.id } : null);
    }
    const d = this.cache.get(path);
    return d ? { ...d } : null;
  }
  async need(path: string, label = 'Record'): Promise<Doc> {
    return (await this.get(path)) ?? fail(`${label} not found`, 'not-found');
  }
  async query(q: Query): Promise<Doc[]> {
    const snap = await this.tx.get(q);
    return snap.docs.map((d) => {
      const path = d.ref.path.replace(/^tenants\/[^/]+\//, '');
      if (!this.cache.has(path)) this.cache.set(path, { ...d.data(), id: d.id });
      return { ...this.cache.get(path)! };
    });
  }
  set(path: string, data: Doc) {
    this.cache.set(path, { ...data, id: path.split('/').pop() });
    this.dirty.add(path);
  }
  async update(path: string, patch: Doc) {
    const cur = await this.need(path);
    this.set(path, { ...cur, ...patch, updatedAt: now() });
  }
  create(collection: string, data: Doc, id = newId()) {
    const row = { createdAt: now(), createdBy: this.actor.uid, createdByName: this.actor.name, ...data };
    this.set(`${collection}/${id}`, row);
    return id;
  }
  flush() {
    for (const path of this.dirty) {
      const data = this.cache.get(path)!;
      // Firestore rejects undefined values.
      this.tx.set(db().doc(path), JSON.parse(JSON.stringify(data)));
    }
  }

  async settings(): Promise<Settings> {
    return { ...DEFAULT_SETTINGS, ...((await this.get('settings/business')) as Partial<Settings> | null) };
  }
  /** Sequential human-readable numbers, unique because the counter is read inside the transaction. */
  async nextNo(key: string, prefix: string) {
    const c = await this.get(`counters/${key}`);
    const n = (c?.n ?? 0) + 1;
    this.set(`counters/${key}`, { n });
    return `${prefix}-${String(n).padStart(5, '0')}`;
  }
  notify(type: string, title: string, body: string, audience: Role[], link = '', id = newId()) {
    this.set(`notifications/${id}`, { type, title, body, audience, link, readBy: [], createdAt: now(), date: pkDate() });
  }
  audit(action: string, target: string, details: Doc = {}) {
    this.create('audit_logs', { action, target, details, date: pkDate(), role: this.actor.role });
  }

  /** The only place account balances change. Positive amount = money in. */
  async moveMoney(e: { amount: number; method?: PaymentMethod; accountId?: string; type: string; description: string; refType?: string; refId?: string; reversalOf?: string }) {
    const amount = money(e.amount);
    if (!amount) fail('Amount must not be zero', 'invalid-argument');
    const accountId = e.accountId || METHOD_ACCOUNT[e.method ?? 'cash'];
    const account = await this.need(`accounts/${accountId}`, 'Account');
    const balance = money(account.balance + amount);
    await this.update(`accounts/${accountId}`, { balance });
    return this.create('financial_transactions', {
      date: pkDate(), amount, accountId, accountName: account.name, method: e.method ?? account.type,
      type: e.type, description: e.description, refType: e.refType ?? '', refId: e.refId ?? '',
      balanceAfter: balance, reversalOf: e.reversalOf ?? '', reversed: false,
    });
  }

  /** Party ledger. debit raises what a customer owes; for suppliers it raises what we owe. */
  async ledger(partyType: 'customer' | 'supplier', partyId: string, debit: number, credit: number, description: string, refId = '', date = pkDate()) {
    const col = partyType === 'customer' ? 'customers' : 'suppliers';
    const party = await this.need(`${col}/${partyId}`, partyType);
    const balance = money((party.balance ?? 0) + debit - credit);
    await this.update(`${col}/${partyId}`, { balance });
    this.create('ledger_entries', { partyType, partyId, partyUid: party.uid ?? '', date, debit: money(debit), credit: money(credit), balanceAfter: balance, description, refId });
  }
}

export async function run<T>(actor: Actor, fn: (u: Unit) => Promise<T>): Promise<T> {
  return db().runTransaction(async (tx) => {
    const u = new Unit(tx, actor);
    const result = await fn(u);
    u.flush();
    return result;
  });
}
