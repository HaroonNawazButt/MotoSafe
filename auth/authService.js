// auth/authService.js — sign up, log in, log out and the rider's profile (Firebase Auth + Realtime Database).
//
// Database layout (each rider can only read / write their own branch, see the database rules):
//   users/{uid}/profile    { name, email, phone, createdAt }
//   users/{uid}/contacts   { <id>: { id, name, phone, relation, primary, initials, color1 } }
//   users/{uid}/rides      { <rideId>: { …one ride… } }
import { useEffect, useState } from "react";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  onAuthStateChanged,
  updateProfile as updateAuthProfile,
} from "firebase/auth";
import { ref, get, set, update } from "firebase/database";
import { auth, db } from "../config/firebaseConfig";
import { pullContactsAfterLogin, clearLocalContacts } from "./contactsStore";

const beforeLogout = new Set();          // e.g. the ride tracker saves an unfinished ride
export function onBeforeLogout(fn) { beforeLogout.add(fn); return () => beforeLogout.delete(fn); }

export const currentUser = () => auth.currentUser;
export const currentUid = () => (auth.currentUser ? auth.currentUser.uid : null);

// Friendly messages for the usual Firebase errors
export function authErrorText(e) {
  const code = (e && e.code) || "";
  if (code.includes("invalid-email")) return "That email address doesn't look right.";
  if (code.includes("email-already-in-use")) return "An account with this email already exists. Please log in.";
  if (code.includes("weak-password")) return "Password must be at least 6 characters.";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found"))
    return "Wrong email or password.";
  if (code.includes("too-many-requests")) return "Too many attempts. Please wait a minute and try again.";
  if (code.includes("network-request-failed")) return "No internet connection. Please check your network.";
  if (code.includes("operation-not-allowed")) return "Email sign-in is not enabled in Firebase yet.";
  if (code.includes("permission-denied") || code.includes("PERMISSION_DENIED"))
    return "The database refused access. Please check the Firebase database rules.";
  return (e && e.message) || "Something went wrong. Please try again.";
}

export async function signUp({ name, email, phone, password }) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  try { await updateAuthProfile(cred.user, { displayName: name.trim() }); } catch (_) {}
  await set(ref(db, `users/${cred.user.uid}/profile`), {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    phone: (phone || "").trim(),
    createdAt: Date.now(),
  });
  await pullContactsAfterLogin(cred.user.uid);      // contacts saved before accounts existed are kept
  return cred.user;
}

export async function logIn(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await pullContactsAfterLogin(cred.user.uid);
  return cred.user;
}

export async function logOut() {
  for (const fn of beforeLogout) { try { await fn(); } catch (_) {} }
  await clearLocalContacts();                       // the next rider on this phone starts clean
  await signOut(auth);
}

export function resetPassword(email) {
  return sendPasswordResetEmail(auth, email.trim());
}

export async function getProfile(uid = currentUid()) {
  if (!uid) return null;
  const snap = await get(ref(db, `users/${uid}/profile`));
  const p = snap.val() || {};
  const u = auth.currentUser;
  return {
    name: p.name || (u && u.displayName) || "Rider",
    email: p.email || (u && u.email) || "",
    phone: p.phone || "",
    createdAt: p.createdAt || null,
  };
}

export async function saveProfile(changes, uid = currentUid()) {
  if (!uid) throw new Error("Not logged in.");
  const clean = {};
  if (typeof changes.name === "string") clean.name = changes.name.trim();
  if (typeof changes.phone === "string") clean.phone = changes.phone.trim();
  // the login email itself is changed in Firebase Auth, not here
  await update(ref(db, `users/${uid}/profile`), clean);
  if (clean.name && auth.currentUser) { try { await updateAuthProfile(auth.currentUser, { displayName: clean.name }); } catch (_) {} }
  return getProfile(uid);
}

// React hook: { user, ready } — ready becomes true once Firebase knows whether someone is logged in
export function useAuthUser() {
  const [state, setState] = useState({ user: auth.currentUser, ready: !!auth.currentUser });
  useEffect(() => onAuthStateChanged(auth, (user) => setState({ user, ready: true })), []);
  return state;
}
