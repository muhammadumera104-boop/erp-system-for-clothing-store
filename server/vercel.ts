// Free-plan server: runs the same server actions as the Cloud Functions inside a Vercel function.
// Bundled into api/rpc.js by `npm run build:api`.
import { createHash } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { HttpsError } from 'firebase-functions/v2/https';
import { db, siteId } from '../functions/src/core';
import { closeDay, erp, forSite, session, updateMyProfile } from '../functions/src/index';
import { addDays, can, pkDate } from '../shared/domain';

/**
 * Signs one direct-to-Cloudinary upload for staff who may save that kind of record.
 * The API secret stays on the server; only the signature goes to the browser.
 */
const uploadSignature = {
  async run(request: any) {
    return forSite(request, async (data) => {
    const { auth } = request;
    const kind = data?.folder;
    if (kind !== 'products' && kind !== 'receipts') throw new HttpsError('invalid-argument', 'Unknown upload type');
    const profile = (await db().doc(`users/${auth.uid}`).get()).data();
    if (!profile?.active || !can(profile.role, kind === 'products' ? 'saveProduct' : 'addExpense')) throw new HttpsError('permission-denied', 'You do not have permission to upload this');
    // Pasted values often carry stray spaces, newlines or quotes.
    const [cloudName, apiKey, secret] = ['CLOUD_NAME', 'API_KEY', 'API_SECRET'].map((k) => (process.env[`CLOUDINARY_${k}`] ?? '').replace(/^[\s"']+|[\s"']+$/g, ''));
    if (!cloudName || !apiKey || !secret) throw new HttpsError('failed-precondition', 'Image uploads are not configured yet');
    // Parameters must stay in alphabetical order: Cloudinary signs them that way.
    const params = { allowed_formats: 'jpg,jpeg,png,webp,pdf', folder: siteId() ? `erp/${siteId()}/${kind}` : `erp/${kind}`, timestamp: String(Math.floor(Date.now() / 1000)) };
    const signature = createHash('sha1').update(Object.entries(params).map(([k, v]) => `${k}=${v}`).join('&') + secret).digest('hex');
    return { cloudName, fields: { ...params, api_key: apiKey, signature } };
    });
  },
};

const functions: Record<string, { run: (request: any) => any }> = { erp, session, updateMyProfile, uploadSignature };
const STATUS: Record<string, number> = { 'invalid-argument': 400, unauthenticated: 401, 'permission-denied': 403, 'not-found': 404, 'already-exists': 409, 'failed-precondition': 412, internal: 500 };

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  const send = (status: number, body: object) => res.status(status).json(body);
  const bearer = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
  try {
    // Daily closing, called by Vercel Cron shortly after midnight Pakistan time.
    if (req.method === 'GET') {
      if (!process.env.CRON_SECRET || bearer !== process.env.CRON_SECRET) return send(401, { error: { code: 'unauthenticated', message: 'Not allowed' } });
      await closeDay(addDays(pkDate(), -1));
      return send(200, { result: 'closed' });
    }
    if (req.method !== 'POST') return send(405, { error: { code: 'invalid-argument', message: 'POST only' } });
    const { name, data } = req.body ?? {};
    if (!Object.hasOwn(functions, name)) throw new HttpsError('not-found', 'Unknown function');
    const token = bearer ? await getAuth().verifyIdToken(bearer, true).catch(() => null) : null;
    if (!token) throw new HttpsError('unauthenticated', 'Please sign in');
    return send(200, { result: (await functions[name].run({ auth: { uid: token.uid, token }, data })) ?? null });
  } catch (e) {
    if (e instanceof HttpsError) return send(STATUS[e.code] ?? 500, { error: { code: e.code, message: e.message } });
    console.error(e);
    return send(500, { error: { code: 'internal', message: 'Something went wrong. Please try again.' } });
  }
}
