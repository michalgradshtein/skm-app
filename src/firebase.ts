import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { getDatabase } from 'firebase/database';

// Values come from .env (see .env.example). The web config is not a secret:
// security rules (firestore.rules, database.rules.json) protect the data.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FB_API_KEY,
  authDomain: import.meta.env.VITE_FB_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FB_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FB_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FB_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FB_APP_ID,
  databaseURL: import.meta.env.VITE_FB_DATABASE_URL,
};

export const COURSE_ID: string = import.meta.env.VITE_COURSE_ID || 'ono-2026-ai-comm';
export const INSTRUCTOR_EMAIL: string = (import.meta.env.VITE_INSTRUCTOR_EMAIL || '').toLowerCase();
/** How students see the instructor where she plays (the practice map). */
export const INSTRUCTOR_NAME = 'מיכל גרדשטיין';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Offline cache keeps the last map on screen when the connection drops (spec 7.11).
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  // an empty optional field (e.g. no link, only a note) is left out instead of failing the save
  ignoreUndefinedProperties: true,
});
export const rtdb = getDatabase(app);
