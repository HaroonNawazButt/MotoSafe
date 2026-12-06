// voice/helmetLink.js
// ─────────────────────────────────────────────────────────────
// Links the app to the HELMET's voice assistant (helmet button → server → helmet speaker).
// Uses the SAME server address + access code as the Voice screen (voiceApi.getServer)
// and the SAME live data as the Voice screen (liveContext: phone battery, helmet status, GPS).
//
//  1. Every 30 s (and when the app comes back to the foreground) it sends that live data to
//     the server, so the helmet can answer "what's my phone battery?" / "where am I?".
//  2. It waits for what the rider asked through the helmet (or the app) and does the phone part:
//       "go to LUMS" / "LUMS le chalo"                    → voice navigation: the app sends its GPS, the SERVER
//                                                           plans the route and the helmet fetches each prompt (navVoice.js)
//       "call my emergency contact" / "ammi ko call karo" → calls the primary emergency contact
//       "send my location" / "madad"                      → SMS with a map link to the contacts
//       "start ride" / "ride shuru karo"                  → the server asks "Where do you want to go?":
//                                                           a place → navigation (+ ride), "just start" → ride only
//       "stop ride" / "ride band karo"                    → ride saved to History + navigation stopped
//  3. Screens can listen with onHelmetConversation(fn) (the Voice screen shows the exchange).
//
// Nothing here changes how the Voice screen itself talks to the server.
// ─────────────────────────────────────────────────────────────
import { useEffect, useRef } from "react";
import { AppState, Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SMS from "expo-sms";
import { getServer, HELMET_DEVICE_ID } from "./voiceApi";
import { useLiveContext } from "./liveContext";
import { startNavigation, beginStreaming, endStreaming, resumeIfRunning, sayOnPhone, getNavFix, isNavigating } from "./navVoice";
import { startRide, endRide } from "../rides/rideTracker";

const CONTACTS_KEY = "motosafe_emergency_contacts";   // same key contacts.jsx / EmergencySOSModal use
const CONTEXT_EVERY_MS = 30000;
const CONTEXT_EVERY_NAV_MS = 10000;                   // fresher while navigating ("where am I", "how far")

const POLL_TIMEOUT_MS = 35000;                        // server answers within 25 s

// ── tiny event hub so any screen can show helmet conversations ──
const listeners = new Set();
export function onHelmetConversation(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = (ev) => listeners.forEach((fn) => { try { fn(ev); } catch (_) {} });

async function request(path, { method = "GET", body, timeoutMs = 15000 } = {}) {
  const { url, code } = await getServer();
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url + path, {
      method, signal: ctl.signal,
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(code ? { "x-access-code": code } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(json.error || `Server error ${res.status}`), { status: res.status });
    return json;
  } finally { clearTimeout(t); }
}

async function loadContacts() {
  try { return JSON.parse((await AsyncStorage.getItem(CONTACTS_KEY)) || "[]") || []; } catch (_) { return []; }
}

export function openDirections(query) {
  const q = encodeURIComponent(query);
  const nativeUrl = Platform.OS === "android" ? `google.navigation:q=${q}&mode=l` : `comgooglemaps://?daddr=${q}&directionsmode=driving`;
  const webUrl = `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=two-wheeler`;
  Linking.openURL(nativeUrl).catch(() => Linking.openURL(webUrl).catch(() => {}));
}

export function useHelmetBridge({ onNavigate, onStopNavigation } = {}) {
  const live = useLiveContext();
  const liveRef = useRef(live.get); liveRef.current = live.get;
  const handlers = useRef({}); handlers.current = { onNavigate, onStopNavigation };

  // 1) keep the server up to date with the phone's live data
  useEffect(() => {
    let stopped = false, warned = false;
    let lastPost = 0;
    const post = async () => {
      if (stopped) return;
      lastPost = Date.now();
      try {
        const context = await liveRef.current();
        const fix = getNavFix();                      // GPS from the navigation is fresher than liveContext's
        if (fix) context.loc = { lat: fix.lat, lon: fix.lon };
        await request("/api/context", { method: "POST", body: { deviceId: HELMET_DEVICE_ID, context } });
      } catch (e) {
        if (!warned) { warned = true; console.log("[helmetBridge] context not sent:", e.message); }
      }
    };
    post();
    resumeIfRunning();                                // app reopened during a navigation → keep sending GPS
    const timer = setInterval(() => {
      const every = isNavigating() ? CONTEXT_EVERY_NAV_MS : CONTEXT_EVERY_MS;
      if (Date.now() - lastPost >= every - 500) post();
    }, CONTEXT_EVERY_NAV_MS);
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") post(); });
    return () => { stopped = true; clearInterval(timer); sub.remove(); };
  }, []);

  // 2) wait for helmet questions / commands (long-poll: the server replies as soon as something happens)
  useEffect(() => {
    let stopped = false;
    const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
    (async () => {
      let last = null;
      while (!stopped) {
        try {
          if (last === null) {                     // start from "now", never replay old commands
            const j = await request(`/api/helmet/events?deviceId=${encodeURIComponent(HELMET_DEVICE_ID)}&after=-1`);
            last = j.last || 0;
            continue;
          }
          const j = await request(`/api/helmet/events?deviceId=${encodeURIComponent(HELMET_DEVICE_ID)}&after=${last}`, { timeoutMs: POLL_TIMEOUT_MS });
          for (const ev of j.events || []) {
            last = Math.max(last, ev.id);
            if (!stopped) handle(ev);
          }
        } catch (e) {
          // 404 = the server doesn't have the helmet routes yet; 401 = access code missing → retry slowly
          await sleep(e.status === 404 || e.status === 401 ? 60000 : 5000);
        }
      }
    })();
    return () => { stopped = true; };
  }, []);

  const handle = async (ev) => {
    if (ev.kind === "conversation") { emit(ev); return; }
    if (ev.kind === "nav_started") { beginStreaming(); return; }
    if (ev.kind === "nav_ended") { endStreaming(); return; }
    if (ev.kind === "say") { sayOnPhone(ev.text); return; }          // the helmet isn't listening
    if (ev.kind !== "action") return;
    const h = handlers.current;
    const contacts = await loadContacts();
    const primary = contacts.find((c) => c.primary) || contacts[0];
    switch (ev.action) {
      case "navigate":
        if (h.onNavigate) h.onNavigate(ev.query, ev);
        else startNavigation(ev.query, { voiceLang: ev.voiceLang || "en" })
          .then((r) => { if (!r.ok) console.log("[helmetBridge] navigation not started:", r.error); });
        break;
      case "stop_navigation":
        endStreaming();                                // the server already stopped it and said so
        if (h.onStopNavigation) h.onStopNavigation();
        break;
      case "start_ride":                               // "start ride" → "just start" (or no answer): ride without navigation
        startRide({ source: "voice" })
          .then((r) => { if (!r.ok) console.log("[helmetBridge] ride not started:", r.error); });
        break;
      case "stop_ride":                                // the server already stopped the navigation
        endStreaming();
        if (h.onStopNavigation) h.onStopNavigation();
        endRide()
          .then((r) => console.log("[helmetBridge] ride stopped:", r.saved ? "saved" : r.reason));
        break;
      case "call_emergency":
        if (primary?.phone) Linking.openURL(`tel:${String(primary.phone).replace(/[^\d+]/g, "")}`).catch(() => {});
        else console.log("[helmetBridge] no emergency contact saved");
        break;
      case "sos": {
        const ctx = await liveRef.current().catch(() => ({}));
        const where = ctx?.loc ? `https://maps.google.com/?q=${ctx.loc.lat},${ctx.loc.lon}` : "location unavailable";
        const nums = contacts.map((c) => c.phone).filter((p) => p && String(p).trim() && p !== "—");
        try {
          if (nums.length && (await SMS.isAvailableAsync())) await SMS.sendSMSAsync(nums, `MotoSafe SOS: the rider asked for help. Location: ${where}`);
        } catch (e) { console.log("[helmetBridge] SOS SMS:", e.message); }
        break;
      }
      default: break;
    }
  };
}