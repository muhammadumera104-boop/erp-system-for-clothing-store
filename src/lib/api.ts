import { httpsCallable } from 'firebase/functions';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, emulated, functions, storage } from './firebase';
import { site } from './tenant';

export const newRequestId = (): string => crypto.randomUUID();

/** Runs a server function: Cloud Functions emulator locally, the Vercel function when live. */
export async function call<T = any>(name: 'erp' | 'session' | 'updateMyProfile' | 'uploadSignature', data: object): Promise<T> {
  data = site ? { ...data, site } : data;
  // JSON round-trip: drops empty (undefined) fields as the live request does; the callable SDK would send null.
  if (emulated) return (await httpsCallable(functions, name, { timeout: 120000 })(JSON.parse(JSON.stringify(data)))).data as T;
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` }, body: JSON.stringify({ name, data }) })
    .catch(() => { throw new Error('Cannot reach the server. Check your internet connection.'); });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) throw new Error(body?.error?.message ?? 'The server is not available.');
  return body.result as T;
}

/** Calls a trusted server action. Pass the same requestId on retries to avoid duplicates. */
export async function api<T = any>(action: string, data: object = {}, requestId = newRequestId()): Promise<T> {
  return call<T>('erp', { action, data, requestId });
}

export async function upload(folder: 'products' | 'receipts', file: File) {
  if (file.size > 5 * 1024 * 1024) throw new Error('File must be smaller than 5 MB');
  // Live site: Cloudinary, using a short-lived signature from the server. Emulator: Firebase Storage.
  if (!emulated) {
    const { cloudName, fields } = await call<{ cloudName: string; fields: Record<string, string> }>('uploadSignature', { folder });
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', file);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`, { method: 'POST', body: form });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.secure_url) throw new Error(body?.error?.message ?? 'Upload failed');
    return body.secure_url as string;
  }
  const target = ref(storage, `${folder}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g, '_')}`);
  await uploadBytes(target, file, { contentType: file.type });
  return getDownloadURL(target);
}

export function errorText(e: unknown) {
  const err = e as { code?: string; message?: string };
  const code = err.code ?? '';
  if (/invalid-credential|wrong-password|user-not-found/.test(code)) return 'Email or password is incorrect.';
  if (/email-already-in-use/.test(code)) return 'An account with this email already exists.';
  if (/weak-password/.test(code)) return 'Password must be at least 6 characters.';
  if (/too-many-requests/.test(code)) return 'Too many attempts. Please wait a few minutes.';
  if (/user-disabled/.test(code)) return 'This account has been deactivated.';
  if (/configuration-not-found|operation-not-allowed/.test(code)) return 'Sign-in is not enabled for this Firebase project yet.';
  if (/network|unavailable/.test(code)) return 'Cannot reach the server. Check your internet connection.';
  if (/functions\/(not-found)$/.test(code) && err.message === 'not-found') return 'Server functions are not deployed yet.';
  return (err.message ?? 'Something went wrong').replace(/^Firebase: /, '');
}
