// voice/navVoice.js — the phone's part of voice navigation: GPS for the server.
// ─────────────────────────────────────────────────────────────
// "go to LUMS" (helmet or app) → server asks the app to start → the app sends its GPS position
// → the SERVER finds the place, plans the route, follows the ride and decides every prompt
// ("In 300 metres, turn right…") → the helmet fetches each prompt from the server over the internet.
//
// The app only: (1) starts the navigation with a fresh GPS position, (2) sends a GPS fix every ~1 s while
// navigating, (3) speaks a prompt on the phone if the server says the helmet isn't listening,
// (4) keeps the screen on. Keep the MotoSafe app open while navigating.
// ─────────────────────────────────────────────────────────────
import * as Location from "expo-location";
import * as Speech from "expo-speech";
import { getServer, HELMET_DEVICE_ID } from "./voiceApi";

let KeepAwake = null;
try { KeepAwake = require("expo-keep-awake"); } catch (_) {}

const FIX_EVERY_MS = 1000;
let sub = null;                      // GPS watch while navigating
let sending = false, lastSent = 0;
let lastFix = null;                  // { lat, lon, accuracy, speed, at }
let state = { active: false };
const listeners = new Set();

export function onNavState(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn); }
function setState(s) { state = s || { active: false }; listeners.forEach((fn) => { try { fn(state); } catch (_) {} }); }
export function isNavigating() { return !!sub; }
export function getNavFix() { return lastFix && Date.now() - lastFix.at < 60000 ? lastFix : null; }

async function api(path, { method = "GET", body, timeoutMs = 20000 } = {}) {
  const { url, code } = await getServer();
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url + path, { method, signal: ctl.signal, body: body ? JSON.stringify(body) : undefined,
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(code ? { "x-access-code": code } : {}) } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j.error || `Server error ${res.status}`), { status: res.status });
    return j;
  } finally { clearTimeout(t); }
}

async function freshFix() {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== "granted") return null;
    const p = (await Location.getLastKnownPositionAsync({ maxAge: 5000, requiredAccuracy: 50 })) ||
              (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }));
    if (!p) return null;
    lastFix = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed, at: Date.now() };
    return lastFix;
  } catch (_) { return null; }
}

// called when the rider said "go to …" (helmet or app)
export async function startNavigation(query, { voiceLang = "en" } = {}) {
  setState({ active: true, phase: "routing", destination: query, nextText: "" });
  const fix = await freshFix();
  try {
    const r = await api("/api/nav/start", { method: "POST", timeoutMs: 30000,
      body: { deviceId: HELMET_DEVICE_ID, query, voiceLang, origin: fix ? { lat: fix.lat, lon: fix.lon } : undefined } });
    if (r.ok && !r.already) { await beginStreaming(); return r; }
    setState({ active: false });
    return r;                                       // the server already told the rider why (not found, no GPS…)
  } catch (e) {
    console.log("[nav] start:", e.message);
    setState({ active: false });
    return { ok: false, error: e.message };
  }
}

// send GPS to the server while a navigation is running
export async function beginStreaming() {
  if (sub) return;
  try { KeepAwake && KeepAwake.activateKeepAwakeAsync && (await KeepAwake.activateKeepAwakeAsync("motosafe-nav")); } catch (_) {}
  try {
    sub = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: FIX_EVERY_MS, distanceInterval: 3 },
      (p) => {
        lastFix = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed, at: Date.now() };
        sendFix();
      },
    );
  } catch (e) { console.log("[nav] GPS watch:", e.message); }
}

async function sendFix() {
  if (sending || !lastFix || Date.now() - lastSent < FIX_EVERY_MS - 100) return;   // never pile up requests
  sending = true; lastSent = Date.now();
  try {
    const s = await api("/api/nav/fix", { method: "POST", timeoutMs: 8000,
      body: { deviceId: HELMET_DEVICE_ID, lat: lastFix.lat, lon: lastFix.lon, accuracy: lastFix.accuracy, speed: lastFix.speed, source: "app" } });
    if (s.active) setState({ ...s, phase: "navigating" });
    else endStreaming();
  } catch (e) { /* weak signal: the next fix will try again */ }
  finally { sending = false; }
}

export function endStreaming() {
  if (sub) { try { sub.remove(); } catch (_) {} sub = null; }
  try { KeepAwake && KeepAwake.deactivateKeepAwake && KeepAwake.deactivateKeepAwake("motosafe-nav"); } catch (_) {}
  setState({ active: false });
}

// Stop button on the card ("Navigation stopped" is spoken in the helmet)
export async function stopNavigation() {
  endStreaming();
  try { await api("/api/nav/stop", { method: "POST", body: { deviceId: HELMET_DEVICE_ID } }); } catch (_) {}
}

// the server couldn't reach the helmet → say it on the phone
export function sayOnPhone(text) {
  try { Speech.speak(text, { language: /[؀-ۿ]/.test(text) ? "ur-PK" : "en-US" }); } catch (_) {}
}

// app (re)opened while a navigation is still running on the server → carry on
export async function resumeIfRunning() {
  try {
    const s = await api(`/api/nav/state?deviceId=${encodeURIComponent(HELMET_DEVICE_ID)}`);
    if (s.active) { setState({ ...s, phase: "navigating" }); await beginStreaming(); }
  } catch (_) {}
}
