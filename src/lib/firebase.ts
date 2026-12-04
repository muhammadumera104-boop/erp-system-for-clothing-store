import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { connectStorageEmulator, getStorage } from 'firebase/storage';

export const emulated = import.meta.env.VITE_USE_EMULATORS === 'true';

// Firebase web config is a public identifier. Access is controlled by Auth and Security Rules.
const config = {
  apiKey: 'AIzaSyC_msqT6AEkNggBuUzzXJzWRkvx2FcsiHs',
  authDomain: 'shop-erp-system.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'shop-erp-system',
  storageBucket: 'shop-erp-system.firebasestorage.app',
  messagingSenderId: '593813416470',
  appId: '1:593813416470:web:45ce5f30d00c857384a337',
  measurementId: 'G-WS19EGDJE8',
};
export const app = initializeApp(emulated ? { ...config, apiKey: 'demo-key', projectId: 'demo-shop-erp', storageBucket: 'demo-shop-erp.appspot.com' } : config);

const siteKey = import.meta.env.VITE_APPCHECK_SITE_KEY;
if (siteKey && !emulated) initializeAppCheck(app, { provider: new ReCaptchaV3Provider(siteKey), isTokenAutoRefreshEnabled: true });

// Storage needs the paid Firebase plan, so uploads are off unless switched on.
export const uploadsEnabled = emulated || import.meta.env.VITE_UPLOADS === 'true';

export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app, 'asia-south1');
export const storage = getStorage(app);

if (emulated) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
}
