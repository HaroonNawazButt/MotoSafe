// config/firebaseConfig.js — Firebase for the whole app.
//   db   → Realtime Database (helmet data + each user's profile, contacts and rides)
//   auth → Firebase Authentication (email + password), remembered on the phone between app starts
import { initializeApp, getApps, getApp } from "firebase/app";
import { getDatabase } from "firebase/database";
import * as FirebaseAuth from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";

const firebaseConfig = {
  apiKey:            "AIzaSyDPFLsjGOFj-km9CPfVgQxJS5vd8UL-9o0",
  authDomain:        "motosafe-70.firebaseapp.com",
  databaseURL:       "https://motosafe-70-default-rtdb.firebaseio.com",
  projectId:         "motosafe-70",
  storageBucket:     "motosafe-70.firebasestorage.app",
  messagingSenderId: "947342689888",
  appId:             "1:947342689888:web:218665ee40cc2aa0b56505",
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Keep the rider logged in after the app is closed (AsyncStorage). initializeAuth may only run once,
// so on a hot reload we fall back to getAuth.
function makeAuth() {
  try {
    const persistence = FirebaseAuth.getReactNativePersistence
      ? FirebaseAuth.getReactNativePersistence(AsyncStorage)
      : undefined;
    return persistence ? FirebaseAuth.initializeAuth(app, { persistence }) : FirebaseAuth.getAuth(app);
  } catch (_) {
    return FirebaseAuth.getAuth(app);
  }
}

export const db = getDatabase(app);
export const auth = makeAuth();
export default app;
