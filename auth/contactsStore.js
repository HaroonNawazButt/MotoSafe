// auth/contactsStore.js — emergency contacts, saved online for the logged-in rider.
//
// Firebase (users/{uid}/contacts) is the master copy, so the contacts follow the rider to any phone.
// A copy is also kept on the phone (AsyncStorage key "motosafe_emergency_contacts", same as before),
// because SOS, the voice assistant's "call my emergency contact" and the accident SMS read it from there
// and must work even without internet.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ref, get, set } from "firebase/database";
import { auth, db } from "../config/firebaseConfig";

export const CONTACTS_KEY = "motosafe_emergency_contacts";

const uidNow = () => (auth.currentUser ? auth.currentUser.uid : null);
const sortPrimaryFirst = (list) => [...list].sort((a, b) => (b.primary === true) - (a.primary === true));

function toList(val) {
  if (!val) return [];
  const arr = Array.isArray(val) ? val : Object.values(val);
  return sortPrimaryFirst(arr.filter((c) => c && c.name));
}
function toMap(list) {
  const out = {};
  for (const c of list) out[String(c.id)] = c;
  return out;
}

async function readLocal() {
  try { return toList(JSON.parse((await AsyncStorage.getItem(CONTACTS_KEY)) || "[]")); } catch (_) { return []; }
}
async function writeLocal(list) {
  try { await AsyncStorage.setItem(CONTACTS_KEY, JSON.stringify(list)); } catch (_) {}
}

// Contacts for the screen: online copy when possible, else the phone copy
export async function loadContacts() {
  const uid = uidNow();
  if (!uid) return readLocal();
  try {
    const snap = await get(ref(db, `users/${uid}/contacts`));
    const list = toList(snap.val());
    await writeLocal(list);
    return list;
  } catch (e) {
    console.log("[contacts] offline, using the phone copy:", e.message);
    return readLocal();
  }
}

// Save the whole list: phone copy first (works offline), then online
export async function saveContacts(list) {
  const sorted = sortPrimaryFirst(list);
  await writeLocal(sorted);
  const uid = uidNow();
  if (uid) {
    try { await set(ref(db, `users/${uid}/contacts`), toMap(sorted)); }
    catch (e) { console.log("[contacts] could not save online:", e.message); throw e; }
  }
  return sorted;
}

// After login / signup: online contacts win. If the account has none yet, contacts already on this phone
// (saved before accounts existed) are uploaded so nothing is lost.
export async function pullContactsAfterLogin(uid) {
  try {
    const snap = await get(ref(db, `users/${uid}/contacts`));
    const online = toList(snap.val());
    if (online.length) { await writeLocal(online); return online; }
    const local = await readLocal();
    if (local.length) await set(ref(db, `users/${uid}/contacts`), toMap(local));
    return local;
  } catch (e) {
    console.log("[contacts] sync after login failed:", e.message);
    return readLocal();
  }
}

export async function clearLocalContacts() {
  try { await AsyncStorage.removeItem(CONTACTS_KEY); } catch (_) {}
}
