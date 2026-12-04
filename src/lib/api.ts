import { httpsCallable } from 'firebase/functions';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { functions, storage } from './firebase';

export const newRequestId = (): string => crypto.randomUUID();

/** Calls a trusted server action. Pass the same requestId on retries to avoid duplicates. */
export async function api<T = any>(action: string, data: object = {}, requestId = newRequestId()): Promise<T> {
  return (await httpsCallable(functions, 'erp', { timeout: 120000 })({ action, data, requestId })).data as T;
}

export async function upload(folder: 'products' | 'receipts', file: File) {
  if (file.size > 5 * 1024 * 1024) throw new Error('File must be smaller than 5 MB');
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
