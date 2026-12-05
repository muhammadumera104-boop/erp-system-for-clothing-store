import { randomBytes } from 'node:crypto';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { z } from 'zod';
import { db, fail, inTenant, now, run, siteId, Unit, type Actor, type Doc } from './core';
import * as s from './schemas';
import { trade } from './handlers/trade';
import { ops } from './handlers/ops';
import { ACTIONS, DEFAULT_ACCOUNTS, DEFAULT_SETTINGS, money, pkDate, sum, type Role } from '../../shared/domain';
import { OWNER_EMAIL, SLUG, TEMPLATE_KEYS, TEMPLATES } from '../../shared/templates';

// Outside Google Cloud (Vercel) the service account comes from a secret environment variable.
const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT;
initializeApp(serviceAccount ? { credential: cert(JSON.parse(serviceAccount)) } : undefined);
setGlobalOptions({ region: 'asia-south1', maxInstances: 10 });

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || OWNER_EMAIL).toLowerCase();
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';

const handlers: Record<string, { schema: z.ZodTypeAny; handle: (u: Unit, data: any) => Promise<unknown> }> = { ...trade, ...ops };

/** Token claims describe the original shop only; other websites read the role from their own user record. */
async function setRole(uid: string, role: Role, extra: Doc = {}) {
  if (!siteId()) await getAuth().setCustomUserClaims(uid, { role, ...extra });
}
const membership = (uid: string) => getFirestore().doc(`memberships/${uid}`);
const join = (uid: string) => membership(uid).set({ sites: FieldValue.arrayUnion(siteId() || '_main') }, { merge: true });
/** True when this login already works somewhere, so no other website may reset its password. */
async function inUse(uid: string) {
  return (await membership(uid).get()).exists || (await getFirestore().doc(`users/${uid}`).get()).exists;
}
async function ensureAuthUser(email: string, displayName: string) {
  try {
    return { user: await getAuth().getUserByEmail(email), created: false };
  } catch (e: any) {
    if (e.code !== 'auth/user-not-found') throw e;
    // No password is set: the person chooses one through the password-reset email.
    return { user: await getAuth().createUser({ email, displayName }), created: true };
  }
}

/**
 * Anyone can sign up with any address. Before an existing, unproven login is given a role, replace its
 * password and end its sessions, so only whoever reads that mailbox can get in (password-reset email).
 */
async function lockUnverified(user: { uid: string; emailVerified: boolean }) {
  if (user.emailVerified || (await inUse(user.uid))) return;
  await getAuth().updateUser(user.uid, { password: randomBytes(32).toString('base64url') });
  await getAuth().revokeRefreshTokens(user.uid);
}

/** Actions that touch Firebase Auth and therefore cannot live inside a Firestore transaction. */
const accountActions: Record<string, { schema: z.ZodTypeAny; handle: (actor: Actor, d: any) => Promise<unknown> }> = {
  createStaffUser: {
    schema: z.object({ employeeId: s.id, email: s.email, role: s.staffRole }),
    async handle(actor, d) {
      const emp = (await db().doc(`employees/${d.employeeId}`).get()).data() ?? fail('Employee not found', 'not-found');
      if (emp!.uid) fail('This employee already has a login');
      const { user } = await ensureAuthUser(d.email, emp!.name);
      const profile = (await db().doc(`users/${user.uid}`).get()).data();
      if (profile) fail('This email already has an account', 'already-exists');
      await lockUnverified(user);
      await setRole(user.uid, d.role, { empId: d.employeeId });
      await join(user.uid);
      await run(actor, async (u) => {
        u.set(`users/${user.uid}`, { email: d.email, name: emp!.name, role: d.role, empId: d.employeeId, active: true, createdAt: now() });
        await u.update(`employees/${d.employeeId}`, { uid: user.uid, email: d.email, role: d.role });
        await u.update(`compensation/${d.employeeId}`, { employeeUid: user.uid });
        u.audit('createStaffUser', user.uid, { role: d.role, email: d.email });
      });
      // Back-fill ownership on records created before the login existed.
      for (const col of ['attendance', 'leave_requests', 'payroll', 'salary_payments', 'salary_advances', 'salary_adjustments']) {
        const rows = await db().collection(col).where('employeeId', '==', d.employeeId).get();
        await Promise.all(rows.docs.map((r) => r.ref.update({ employeeUid: user.uid })));
      }
      const jobs = await db().collection('alterations').where('workerId', '==', d.employeeId).get();
      await Promise.all(jobs.docs.map((r) => r.ref.update({ assignedUid: user.uid })));
      return { uid: user.uid, email: d.email };
    },
  },
  inviteCustomer: {
    schema: z.object({ customerId: s.id, email: s.email }),
    async handle(actor, d) {
      const customer = (await db().doc(`customers/${d.customerId}`).get()).data() ?? fail('Customer not found', 'not-found');
      if (customer!.uid) fail('This customer already has a login');
      const { user } = await ensureAuthUser(d.email, customer!.name);
      if ((await db().doc(`users/${user.uid}`).get()).exists) fail('This email already has an account', 'already-exists');
      await lockUnverified(user);
      await setRole(user.uid, 'customer', { customerId: d.customerId });
      await join(user.uid);
      await run(actor, async (u) => {
        u.set(`users/${user.uid}`, { email: d.email, name: customer!.name, role: 'customer', customerId: d.customerId, active: true, createdAt: now() });
        await u.update(`customers/${d.customerId}`, { uid: user.uid, email: d.email });
        u.audit('inviteCustomer', d.customerId);
      });
      for (const [col, field] of [['sales', 'customerUid'], ['payments', 'customerUid'], ['returns', 'customerUid'], ['alterations', 'customerUid'], ['ledger_entries', 'partyUid']]) {
        const rows = await db().collection(col).where(col === 'ledger_entries' ? 'partyId' : 'customerId', '==', d.customerId).get();
        await Promise.all(rows.docs.map((r) => r.ref.update({ [field]: user.uid })));
      }
      return { email: d.email };
    },
  },
  setUserRole: {
    schema: z.object({ uid: s.id, role: s.staffRole }),
    async handle(actor, d) {
      if (d.uid === actor.uid) fail('You cannot change your own role');
      const ref = db().doc(`users/${d.uid}`);
      const profile = (await ref.get()).data() ?? fail('User not found', 'not-found');
      if (profile!.role === 'customer') fail('Customer accounts cannot be turned into staff accounts');
      await setRole(d.uid, d.role, profile!.empId ? { empId: profile!.empId } : {});
      await ref.update({ role: d.role });
      if (profile!.empId) await db().doc(`employees/${profile!.empId}`).update({ role: d.role });
      await run(actor, async (u) => u.audit('setUserRole', d.uid, { from: profile!.role, to: d.role }));
    },
  },
  setUserActive: {
    schema: z.object({ uid: s.id, active: z.boolean() }),
    async handle(actor, d) {
      if (d.uid === actor.uid) fail('You cannot deactivate yourself');
      // Logins disabled by the earlier version are switched back on when re-activated.
      if (d.active && !siteId()) await getAuth().updateUser(d.uid, { disabled: false });
      await db().doc(`users/${d.uid}`).update({ active: d.active });
      await run(actor, async (u) => u.audit('setUserActive', d.uid, { active: d.active }));
    },
  },
  saveSettings: {
    schema: z.object({
      shopName: s.req, phone: s.text, address: s.text, invoiceFooter: s.text,
      categories: z.array(s.req).min(1).max(60), expenseCategories: z.array(s.req).min(1).max(60),
      taxPercent: z.coerce.number().min(0).max(50), maxStaffDiscountPercent: z.coerce.number().min(0).max(100), allowNegativeStock: z.boolean(),
      loyaltyPer100: z.coerce.number().min(0).max(100), loyaltyValue: z.coerce.number().min(0).max(1000),
      officeStart: s.time, officeEnd: s.time, graceMinutes: z.coerce.number().int().min(0).max(240), workingDays: z.array(z.number().int().min(0).max(6)).max(7),
      latePolicy: z.enum(['manual', 'fixed', 'perMinute']), lateFixedAmount: s.amount, latePerMinute: s.amount, absenceDeductionPerDay: s.amount,
      attendanceMode: z.enum(['self', 'shop', 'both']),
      geofence: z.object({ enabled: z.boolean(), lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180), radiusM: z.coerce.number().min(20).max(5000) }),
      salaryDay: z.coerce.number().int().min(1).max(28),
    }),
    async handle(actor, d) {
      await run(actor, async (u) => { u.set('settings/business', { ...d, updatedAt: now() }); u.audit('saveSettings', 'business'); });
    },
  },
  saveAccount: {
    schema: z.object({ id: s.id.optional(), name: s.req, type: z.enum(['cash', 'bank', 'wallet']) }),
    async handle(actor, d) {
      await run(actor, async (u) => {
        if (d.id) await u.update(`accounts/${d.id}`, { name: d.name, type: d.type });
        else u.create('accounts', { name: d.name, type: d.type, balance: 0 });
        u.audit('saveAccount', d.id ?? d.name);
      });
    },
  },
  markRead: {
    schema: z.object({ ids: z.array(s.id).max(200) }),
    async handle(actor, d) {
      await Promise.all(d.ids.map(async (i: string) => {
        const ref = db().doc(`notifications/${i}`);
        const n = (await ref.get()).data();
        if (n?.audience.includes(actor.role)) await ref.update({ readBy: FieldValue.arrayUnion(actor.uid) });
      }));
    },
  },
  exportBackup: {
    schema: z.object({}),
    async handle(actor) {
      const data: Doc = {};
      let documents = 0;
      for (const col of await db().listCollections()) {
        if (['idempotency', 'tenants', 'memberships'].includes(col.id)) continue;
        const snap = await col.get();
        documents += snap.size;
        data[col.id] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      }
      const exportedAt = now();
      await db().doc('settings/backup').set({ lastExportAt: exportedAt, documents, by: actor.name });
      await run(actor, async (u) => u.audit('exportBackup', 'database', { documents }));
      return { exportedAt, documents, data };
    },
  },
};

/** Websites are created and switched off only by the platform owner, from the original shop. */
function requirePlatform(actor: Actor, email: string, verified: boolean) {
  if (siteId() || actor.role !== 'admin' || !verified || email.toLowerCase() !== ADMIN_EMAIL) throw new HttpsError('permission-denied', 'Only the platform owner can manage websites');
}
const platformActions: Record<string, { schema: z.ZodTypeAny; handle: (actor: Actor, d: any) => Promise<unknown> }> = {
  createSite: {
    schema: z.object({
      slug: z.string().trim().toLowerCase().regex(SLUG, 'use 3-40 small letters, numbers or dashes'), template: z.enum(TEMPLATE_KEYS),
      shopName: s.req, ownerName: s.req, ownerEmail: s.email, phone: s.text, address: s.text, tagline: s.text,
    }),
    async handle(actor, d) {
      const fs = getFirestore();
      const template = TEMPLATES[d.template as keyof typeof TEMPLATES];
      const ownerEmail = d.ownerEmail.toLowerCase();
      const publicRef = fs.doc(`sites/${d.slug}`);
      await fs.runTransaction(async (tx) => {
        if ((await tx.get(publicRef)).exists) fail('This web address is already taken', 'already-exists');
        const createdAt = now();
        // Public part: shown on the website's front page. The owner's email stays private.
        tx.set(publicRef, { shopName: d.shopName, template: d.template, tagline: d.tagline, phone: d.phone, address: d.address, active: true, createdAt });
        tx.set(fs.doc(`site_owners/${d.slug}`), { ownerEmail, ownerName: d.ownerName, createdAt });
        tx.set(fs.doc(`tenants/${d.slug}/settings/business`), { ...DEFAULT_SETTINGS, shopName: d.shopName, phone: d.phone, address: d.address, categories: template.categories, expenseCategories: template.expenseCategories });
        for (const a of DEFAULT_ACCOUNTS) tx.set(fs.doc(`tenants/${d.slug}/accounts/${a.id}`), { name: a.name, type: a.type, balance: 0, createdAt });
      });
      const { user } = await ensureAuthUser(ownerEmail, d.ownerName);
      await lockUnverified(user);
      await inTenant(d.slug, () => join(user.uid));
      await run(actor, async (u) => u.audit('createSite', d.slug, { template: d.template }));
      return { slug: d.slug };
    },
  },
  setSiteActive: {
    schema: z.object({ slug: z.string().regex(SLUG), active: z.boolean() }),
    async handle(actor, d) {
      await getFirestore().doc(`sites/${d.slug}`).update({ active: d.active });
      await run(actor, async (u) => u.audit('setSiteActive', d.slug, { active: d.active }));
    },
  },
};

/** Runs a request inside the website it names, refusing unknown or switched-off websites. */
export async function forSite<T>(request: CallableRequest, fn: (data: any) => Promise<T>): Promise<T> {
  const { site = '', ...data } = (request.data ?? {}) as { site?: unknown };
  if (site === '') return inTenant('', () => fn(data));
  if (typeof site !== 'string' || !SLUG.test(site)) throw new HttpsError('invalid-argument', 'Unknown website');
  const found = (await getFirestore().doc(`sites/${site}`).get()).data();
  if (!found) throw new HttpsError('not-found', 'This website does not exist');
  if (!found.active) throw new HttpsError('permission-denied', 'This website is switched off');
  return inTenant(site, () => fn(data));
}

function requireAuth(request: CallableRequest) {
  if (ENFORCE_APP_CHECK && !request.app) throw new HttpsError('failed-precondition', 'App verification failed');
  if (!request.auth) throw new HttpsError('unauthenticated', 'Please sign in');
  return request.auth;
}

function parse(schema: z.ZodTypeAny, data: unknown) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpsError('invalid-argument', `${issue.path.join('.') || 'input'}: ${issue.message}`);
  }
  return result.data;
}

/** All business writes go through this one callable: auth, role, validation, idempotency. */
export const erp = onCall({ enforceAppCheck: ENFORCE_APP_CHECK, cors: true, timeoutSeconds: 120 }, async (request) => {
  const auth = requireAuth(request);
  return forSite(request, async (body) => {
  const { action, data, requestId } = parse(z.object({ action: z.string(), data: z.unknown(), requestId: z.string().regex(/^[\w-]{8,64}$/) }), body) as { action: string; data: unknown; requestId: string };
  const profile = (await db().doc(`users/${auth.uid}`).get()).data();
  if (!profile || !profile.active) throw new HttpsError('permission-denied', 'Your account is not active');
  const actor: Actor = { uid: auth.uid, role: profile.role, name: profile.name, empId: profile.empId, customerId: profile.customerId };
  if (Object.hasOwn(platformActions, action)) {
    requirePlatform(actor, String(auth.token.email ?? ''), auth.token.email_verified === true);
    return platformActions[action].handle(actor, parse(platformActions[action].schema, data));
  }
  if (!Object.hasOwn(ACTIONS, action) || !ACTIONS[action].includes(actor.role)) throw new HttpsError('permission-denied', 'You do not have permission for this action');

  try {
    if (Object.hasOwn(accountActions, action)) return await accountActions[action].handle(actor, parse(accountActions[action].schema, data));
    const handler = handlers[action];
    const input = parse(handler.schema, data);
    return await run(actor, async (u) => {
      const key = `idempotency/${actor.uid}_${requestId}`;
      const done = await u.get(key);
      if (done) {
        if (done.action !== action) fail('Request id reused', 'invalid-argument');
        return done.result;
      }
      const result = (await handler.handle(u, input)) ?? { ok: true };
      u.set(key, { action, result, createdAt: now() });
      return result;
    });
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    console.error(action, e);
    throw new HttpsError('internal', 'Something went wrong. Please try again.');
  }
  });
});

/**
 * Creates the profile after sign-up. Roles are decided here, never by the client:
 * the configured owner email (once verified) becomes admin, everyone else a customer.
 */
export const session = onCall({ enforceAppCheck: ENFORCE_APP_CHECK, cors: true }, async (request) => {
  const auth = requireAuth(request);
  return forSite(request, async (body) => {
  const input = parse(z.object({ name: z.string().trim().max(100).default(''), phone: z.string().trim().max(30).default('') }), body) as { name: string; phone: string };
  const user = await getAuth().getUser(auth.uid);
  const ref = db().doc(`users/${auth.uid}`);
  const existing = (await ref.get()).data();
  const email = (user.email ?? '').toLowerCase();
  const site = siteId();
  const isOwner = email === (site ? (await getFirestore().doc(`site_owners/${site}`).get()).data()?.ownerEmail : ADMIN_EMAIL);

  if (isOwner && existing?.role !== 'admin') {
    if (!user.emailVerified) return { status: 'verify_email' };
    await setRole(auth.uid, 'admin');
    await join(auth.uid);
    await ref.set({ email, name: existing?.name ?? user.displayName ?? 'Shop Owner', role: 'admin', active: true, createdAt: existing?.createdAt ?? now() });
    const batch = db().batch();
    for (const a of DEFAULT_ACCOUNTS) {
      const accountRef = db().doc(`accounts/${a.id}`);
      if (!(await accountRef.get()).exists) batch.set(accountRef, { name: a.name, type: a.type, balance: 0, createdAt: now() });
    }
    if (!(await db().doc('settings/business').get()).exists) batch.set(db().doc('settings/business'), DEFAULT_SETTINGS);
    batch.set(db().collection('audit_logs').doc(), { action: 'bootstrapAdmin', target: auth.uid, details: {}, createdAt: now(), date: pkDate(), createdBy: auth.uid, createdByName: 'system', role: 'admin' });
    await batch.commit();
    return { status: 'ready', role: 'admin', refresh: true };
  }
  if (existing) {
    if (!existing.active) throw new HttpsError('permission-denied', 'Your account has been deactivated');
    if (!site && user.customClaims?.role !== existing.role) {
      await setRole(auth.uid, existing.role, existing.empId ? { empId: existing.empId } : existing.customerId ? { customerId: existing.customerId } : {});
      return { status: 'ready', role: existing.role, refresh: true };
    }
    return { status: 'ready', role: existing.role };
  }
  // New self-registration: always a customer with a fresh, empty record.
  const name = input.name || user.displayName || email.split('@')[0];
  const customerId = auth.uid;
  await run({ uid: auth.uid, role: 'customer', name }, async (u) => {
    if (await u.get(`users/${auth.uid}`)) return;
    u.create('customers', { name, phone: input.phone, whatsapp: input.phone, email, address: '', notes: '', discountPercent: 0, measurements: '', code: await u.nextNo('customer', 'CUS'), registeredOn: pkDate(), balance: 0, totalPurchases: 0, totalPaid: 0, totalReturns: 0, storeCredit: 0, loyaltyPoints: 0, visits: 0, uid: auth.uid }, customerId);
    u.set(`users/${auth.uid}`, { email, name, role: 'customer', customerId, active: true, createdAt: now() });
  });
  await setRole(auth.uid, 'customer', { customerId });
  await join(auth.uid);
  return { status: 'ready', role: 'customer', refresh: true };
  });
});

/** Customers may edit only their contact details. */
export const updateMyProfile = onCall({ enforceAppCheck: ENFORCE_APP_CHECK, cors: true }, async (request) => {
  const auth = requireAuth(request);
  return forSite(request, async (body) => {
  const d = parse(z.object({ name: s.req, phone: s.text, whatsapp: s.text, address: s.text }), body) as Doc;
  const profile = (await db().doc(`users/${auth.uid}`).get()).data();
  if (!profile?.active || profile.role !== 'customer') throw new HttpsError('permission-denied', 'Not allowed');
  await db().doc(`customers/${profile.customerId}`).update({ ...d, updatedAt: now() });
  await db().doc(`users/${auth.uid}`).update({ name: d.name });
  return { ok: true };
  });
});

/** Automated daily closing summary at 23:55 Pakistan time, plus overdue and salary reminders. */
export const dailyClosing = onSchedule({ schedule: '55 23 * * *', timeZone: 'Asia/Karachi' }, () => closeDay(pkDate()));

export async function closeDay(date: string) {
  const sites = await getFirestore().collection('sites').where('active', '==', true).get();
  for (const site of ['', ...sites.docs.map((d) => d.id)]) await inTenant(site, () => closeSiteDay(date));
}

async function closeSiteDay(date: string) {
  const get = async (col: string) => (await db().collection(col).where('date', '==', date).get()).docs.map((d) => d.data());
  const [sales, expenses, returns, txs] = await Promise.all([get('sales'), get('expenses'), get('returns'), get('financial_transactions')]);
  await db().doc(`daily_closings/${date}`).set({
    date, invoices: sales.length, sales: sum(sales, (x) => x.total), expenses: sum(expenses.filter((e) => e.status !== 'reversed'), (x) => x.amount),
    returns: sum(returns, (x) => x.value), moneyIn: sum(txs.filter((t) => t.amount > 0 && t.type !== 'transfer'), (x) => x.amount),
    moneyOut: money(-sum(txs.filter((t) => t.amount < 0 && t.type !== 'transfer'), (x) => x.amount)), createdAt: now(),
  });
  const alterations = (await db().collection('alterations').where('status', 'in', ['Received', 'Pending', 'In Progress']).get()).docs.map((d) => d.data());
  const overdue = alterations.filter((a) => a.expectedDate < date);
  const settings = (await db().doc('settings/business').get()).data() ?? DEFAULT_SETTINGS;
  const notify = (id: string, title: string, body: string, link: string) =>
    db().doc(`notifications/${id}`).set({ type: id.split('_')[0], title, body, link, audience: ['admin', 'manager'], readBy: [], createdAt: now(), date });
  if (overdue.length) await notify(`overdue_${date}`, 'Overdue alterations', `${overdue.length} alteration(s) are past the expected delivery date`, '/app/alterations');
  if (Number(date.slice(8)) === settings.salaryDay) await notify(`salary_${date}`, 'Salaries due', 'Generate and approve this period’s payroll', '/app/salaries');
}
