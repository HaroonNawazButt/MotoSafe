// rides/rideTracker.js — records a ride and saves it to the rider's history (Firebase users/{uid}/rides).
//
// A ride starts with the Start Ride button on the Dashboard, or by itself when voice navigation starts.
// While it runs it records:
//   • the route (phone GPS), distance, average and top speed, start and end time
//   • head nods and drowsiness alerts      (helmet → Firebase helmet/sensors, helmet/alerts/drowsiness)
//   • accidents with impact force and place (helmet → Firebase helmet/alerts/accident)
//   • harsh turns: 0 for now — the lane change model will fill this in later
// Keep the app open during the ride (Android stops background GPS); the screen stays on by itself.
// An unfinished ride is kept on the phone, so it survives the app being closed and is resumed or saved.
import * as Location from "expo-location";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ref, onValue, push, set, get, remove } from "firebase/database";
import { auth, db } from "../config/firebaseConfig";
import { onBeforeLogout } from "../auth/authService";

let KeepAwake = null;
try { KeepAwake = require("expo-keep-awake"); } catch (_) {}

const ACTIVE_KEY = "motosafe_active_ride";
const MIN_SAVE_S = 60, MIN_SAVE_M = 100;          // shorter rides are not saved (accidental taps)
const RESUME_WITHIN_MS = 30 * 60 * 1000;          // reopened within 30 min → carry on with the ride
const POINT_EVERY_M = 15, POINT_EVERY_MS = 10000, MAX_POINTS = 600;

let ride = null;                // the ride in progress
let gpsSub = null, offSensors = null, offAlerts = null, persistTimer = null;
const listeners = new Set();

// ── helpers ─────────────────────────────────────────────────────
const uidNow = () => (auth.currentUser ? auth.currentUser.uid : null);
const R = 6371000, rad = (d) => (d * Math.PI) / 180;
function distM(a, b) {
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const round5 = (v) => Math.round(v * 1e5) / 1e5;

function publicState() {
  if (!ride) return { active: false };
  const now = Date.now();
  return {
    active: true,
    source: ride.source,
    destination: ride.destination,
    startedAt: ride.startedAt,
    elapsedS: Math.round((now - ride.startedAt) / 1000),
    distanceM: Math.round(ride.distanceM),
    speedKmh: ride.lastSpeed != null ? Math.round(ride.lastSpeed * 3.6) : null,
    nods: ride.nods,
    drowsyAlerts: ride.drowsyAlerts,
    accident: ride.accidents > 0,
    harshTurns: ride.harshTurns,
    gpsOk: !!ride.lastFix && now - ride.lastFix.t < 15000,
  };
}
function emit(extra) {
  const st = { ...publicState(), ...(extra || {}) };
  listeners.forEach((fn) => { try { fn(st); } catch (_) {} });
}
export function onRideState(fn) { listeners.add(fn); fn(publicState()); return () => listeners.delete(fn); }
export const isRiding = () => !!ride;
export const currentRide = () => publicState();

// ── recording ───────────────────────────────────────────────────
function onFix(p) {
  if (!ride) return;
  const c = p.coords || {};
  if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) return;
  if (Number.isFinite(c.accuracy) && c.accuracy > 35) return;          // too rough to use
  const t = p.timestamp || Date.now(), here = [c.latitude, c.longitude];
  const prev = ride.lastFix;
  if (prev) {
    const d = distM(prev.p, here), dt = Math.max(0.5, (t - prev.t) / 1000);
    if (d / dt > 60) return;                                            // a GPS jump, not real movement
    if (d >= 3) ride.distanceM += d;
  }
  const speed = Number.isFinite(c.speed) && c.speed >= 0 ? c.speed
    : prev ? distM(prev.p, here) / Math.max(0.5, (t - prev.t) / 1000) : 0;
  ride.lastSpeed = speed;
  if (speed <= 60) ride.maxSpeed = Math.max(ride.maxSpeed, speed);
  ride.lastFix = { p: here, t };

  const lastPt = ride.points[ride.points.length - 1];
  if (!lastPt || distM(lastPt, here) >= POINT_EVERY_M || t - (ride.lastPointAt || 0) >= POINT_EVERY_MS) {
    ride.points.push([round5(here[0]), round5(here[1])]);
    ride.lastPointAt = t;
  }
  emit();
}

function onSensors(snap) {
  if (!ride) return;
  const s = snap.val() || {};
  const n = Number(s.nod_count);
  if (!Number.isFinite(n)) return;
  if (ride.lastNodCount === null) ride.lastNodCount = n;                // baseline: nods before the ride don't count
  else if (n > ride.lastNodCount) ride.nods += n - ride.lastNodCount;
  ride.lastNodCount = n;
  const key = JSON.stringify(s);
  if (ride.lastSensorsKey && key !== ride.lastSensorsKey) ride.helmetConnected = true;
  ride.lastSensorsKey = key;
  emit();
}

function onAlerts(snap) {
  if (!ride) return;
  const a = snap.val() || {}, acc = a.accident || {}, dr = a.drowsiness || {};
  if (!ride.alertBaseline) {                       // alerts already showing when the ride started are old
    ride.alertBaseline = true;
    ride.lastAccTs = acc.detected ? acc.ts : null;
    ride.lastDrowsyTs = dr.detected ? dr.ts : null;
    return;
  }
  if (acc.detected === true && acc.ts !== ride.lastAccTs) {
    ride.lastAccTs = acc.ts;
    ride.accidents += 1;
    const g = Number(acc.impact_g);
    if (Number.isFinite(g)) ride.maxImpactG = Math.max(ride.maxImpactG, g);
    if (!ride.accidentAt) ride.accidentAt = {
      time: Date.now(), simulated: acc.simulated === true,
      ...(ride.lastFix ? { lat: round5(ride.lastFix.p[0]), lon: round5(ride.lastFix.p[1]) } : {}),
    };
  }
  if (dr.detected === true && dr.ts !== ride.lastDrowsyTs) {
    ride.lastDrowsyTs = dr.ts;
    ride.drowsyAlerts += 1;
  }
  emit();
}

async function persist() {
  if (!ride) return;
  try { await AsyncStorage.setItem(ACTIVE_KEY, JSON.stringify({ ...ride, savedAt: Date.now() })); } catch (_) {}
}

async function startWatchers() {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status === "granted") {
      gpsSub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 2000, distanceInterval: 5 }, onFix);
    }
  } catch (e) { console.log("[ride] GPS:", e.message); }
  try {
    offSensors = onValue(ref(db, "helmet/sensors"), onSensors, () => {});
    offAlerts = onValue(ref(db, "helmet/alerts"), onAlerts, () => {});
  } catch (e) { console.log("[ride] helmet data:", e.message); }
  try { KeepAwake && KeepAwake.activateKeepAwakeAsync && (await KeepAwake.activateKeepAwakeAsync("motosafe-ride")); } catch (_) {}
  clearInterval(persistTimer);
  persistTimer = setInterval(persist, 15000);
}

function stopWatchers() {
  if (gpsSub) { try { gpsSub.remove(); } catch (_) {} gpsSub = null; }
  if (offSensors) { try { offSensors(); } catch (_) {} offSensors = null; }
  if (offAlerts) { try { offAlerts(); } catch (_) {} offAlerts = null; }
  clearInterval(persistTimer); persistTimer = null;
  try { KeepAwake && KeepAwake.deactivateKeepAwake && KeepAwake.deactivateKeepAwake("motosafe-ride"); } catch (_) {}
}

// ── start / end ─────────────────────────────────────────────────
export async function startRide({ source = "button", destination = "" } = {}) {
  if (ride) {                                       // already riding: navigation just adds its destination
    if (destination) { ride.destination = destination; emit(); }
    return { ok: true, already: true };
  }
  const uid = uidNow();
  if (!uid) return { ok: false, error: "Please log in to record rides." };
  ride = {
    uid, source, destination, startedAt: Date.now(),
    points: [], distanceM: 0, maxSpeed: 0, lastSpeed: null, lastFix: null, lastPointAt: 0,
    nods: 0, lastNodCount: null, drowsyAlerts: 0, harshTurns: 0,
    accidents: 0, maxImpactG: 0, accidentAt: null, alertBaseline: false, lastAccTs: null, lastDrowsyTs: null,
    helmetConnected: false, lastSensorsKey: "",
  };
  await startWatchers();
  persist();
  emit();
  console.log(`[ride] started (${source})`);
  return { ok: true };
}

async function placeName(pt) {
  if (!pt) return "";
  try {
    const [a] = await Location.reverseGeocodeAsync({ latitude: pt[0], longitude: pt[1] });
    if (!a) return "";
    return a.district || a.subregion || a.street || a.name || a.city || "";
  } catch (_) { return ""; }
}

function downsample(points) {
  if (points.length <= MAX_POINTS) return points;
  const step = points.length / MAX_POINTS, out = [];
  for (let i = 0; i < MAX_POINTS - 1; i++) out.push(points[Math.floor(i * step)]);
  out.push(points[points.length - 1]);
  return out;
}

function statusOf(r) {
  if (r.accident) return "Alert";
  if (r.drowsyAlerts > 0 || r.nods >= 3 || r.harshTurns > 0) return "Warning";
  return "Safe";
}

async function buildRecord(r, endedAt) {
  const durationS = Math.max(1, Math.round((endedAt - r.startedAt) / 1000));
  const startPlace = await placeName(r.points[0]);
  const endPlace = await placeName(r.points[r.points.length - 1]);
  const title = r.destination
    ? `Ride to ${r.destination}`
    : startPlace && endPlace && startPlace !== endPlace ? `${startPlace} to ${endPlace}`
    : startPlace ? `Ride around ${startPlace}` : "Ride";
  const rec = {
    title,
    source: r.source,
    destination: r.destination || "",
    startedAt: r.startedAt,
    endedAt,
    durationS,
    distanceM: Math.round(r.distanceM),
    avgSpeedKmh: Math.round((r.distanceM / durationS) * 3.6 * 10) / 10,
    maxSpeedKmh: Math.round(r.maxSpeed * 3.6 * 10) / 10,
    startPlace,
    endPlace,
    route: downsample(r.points),
    nods: r.nods,
    drowsyAlerts: r.drowsyAlerts,
    harshTurns: r.harshTurns,
    accident: r.accidents > 0,
    accidents: r.accidents,
    maxImpactG: Math.round(r.maxImpactG * 100) / 100,
    accidentAt: r.accidentAt || null,
    helmetConnected: r.helmetConnected,
  };
  rec.status = statusOf(rec);
  return rec;
}

// → { saved: true, id, ride } | { saved: false, reason }
export async function endRide({ save = true } = {}) {
  if (!ride) return { saved: false, reason: "No ride in progress." };
  const r = ride;
  ride = null;
  stopWatchers();
  try { await AsyncStorage.removeItem(ACTIVE_KEY); } catch (_) {}
  const endedAt = r.endedAt || Date.now();
  const durationS = (endedAt - r.startedAt) / 1000;
  if (!save) { emit(); return { saved: false, reason: "Ride discarded." }; }
  if (durationS < MIN_SAVE_S && r.distanceM < MIN_SAVE_M && r.accidents === 0) {
    emit({ lastResult: "too-short" });
    return { saved: false, reason: "Ride was too short to save (under 1 minute and 100 m)." };
  }
  const rec = await buildRecord(r, endedAt);
  try {
    const node = push(ref(db, `users/${r.uid}/rides`));
    await set(node, rec);
    emit({ lastResult: "saved", lastRideId: node.key });
    console.log(`[ride] saved ${node.key}: ${rec.distanceM} m, ${rec.durationS} s`);
    return { saved: true, id: node.key, ride: { id: node.key, ...rec } };
  } catch (e) {
    // keep it on the phone and try again next time the app starts
    try {
      const pending = JSON.parse((await AsyncStorage.getItem("motosafe_pending_rides")) || "[]");
      pending.push({ uid: r.uid, rec });
      await AsyncStorage.setItem("motosafe_pending_rides", JSON.stringify(pending));
    } catch (_) {}
    emit({ lastResult: "pending" });
    return { saved: false, reason: "No internet: the ride is kept on this phone and will be uploaded later." };
  }
}

// App (re)started: carry on with a recent unfinished ride, save an old one, upload rides saved offline
export async function restoreRides() {
  const uid = uidNow();
  if (!uid) return;
  try {
    const pending = JSON.parse((await AsyncStorage.getItem("motosafe_pending_rides")) || "[]");
    const left = [];
    for (const p of pending) {
      if (p.uid !== uid) { left.push(p); continue; }
      try { await set(push(ref(db, `users/${uid}/rides`)), p.rec); } catch (_) { left.push(p); }
    }
    await AsyncStorage.setItem("motosafe_pending_rides", JSON.stringify(left));
  } catch (_) {}
  if (ride) return;
  let saved = null;
  try { saved = JSON.parse((await AsyncStorage.getItem(ACTIVE_KEY)) || "null"); } catch (_) {}
  if (!saved || saved.uid !== uid) return;
  if (Date.now() - (saved.savedAt || 0) < RESUME_WITHIN_MS) {
    ride = { ...saved, alertBaseline: false, lastNodCount: null };
    await startWatchers();
    emit();
    console.log("[ride] resumed an unfinished ride");
  } else {
    ride = { ...saved, endedAt: saved.lastFix ? saved.lastFix.t : saved.savedAt };
    await endRide();                               // closed long ago: save it, ending at the last GPS fix
  }
}

// logging out in the middle of a ride saves it first
onBeforeLogout(async () => { if (ride) await endRide(); });

// ── history ─────────────────────────────────────────────────────
export async function loadRides(uid = uidNow()) {
  if (!uid) return [];
  const snap = await get(ref(db, `users/${uid}/rides`));
  const val = snap.val() || {};
  return Object.entries(val)
    .map(([id, r]) => ({ id, ...r, route: Array.isArray(r.route) ? r.route : Object.values(r.route || {}) }))
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
}

export async function deleteRide(id, uid = uidNow()) {
  if (!uid || !id) return;
  await remove(ref(db, `users/${uid}/rides/${id}`));
}
