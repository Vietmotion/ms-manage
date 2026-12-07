import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

const requiredKeys = Object.entries(firebaseConfig).filter(([, value]) => !value);
const missingFirebaseKeys = requiredKeys.map(([key]) => key);
const isFirebaseConfigured = missingFirebaseKeys.length === 0;

if (!isFirebaseConfigured && import.meta.env.DEV) {
  console.warn("Missing Firebase env values:", missingFirebaseKeys);
}

const app = isFirebaseConfigured ? initializeApp(firebaseConfig) : null;

export const auth = app
  ? getAuth(app)
  : (null as unknown as ReturnType<typeof getAuth>);
export const db = app
  ? getFirestore(app)
  : (null as unknown as ReturnType<typeof getFirestore>);
export const storage = app
  ? getStorage(app)
  : (null as unknown as ReturnType<typeof getStorage>);
export const googleProvider = new GoogleAuthProvider();

export const firebaseSetup = {
  isConfigured: isFirebaseConfigured,
  missingKeys: missingFirebaseKeys
};
