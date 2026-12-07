import { initializeApp } from 'firebase/app';
import { getAuth, inMemoryPersistence, setPersistence } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyD7cN9rgiRY3el5NlLqjMok4Q-XtpQg074',
  authDomain: 'norunmath.firebaseapp.com',
  projectId: 'norunmath',
  storageBucket: 'norunmath.firebasestorage.app',
  messagingSenderId: '743250206929',
  appId: '1:743250206929:web:29e96699931997fa9925f0',
  measurementId: 'G-9HP9Z6BW60',
};

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app);
export const auth = getAuth(app);

// Keep admin session strictly in memory (consistent with zero-localStorage policy)
export const authReady = setPersistence(auth, inMemoryPersistence);
