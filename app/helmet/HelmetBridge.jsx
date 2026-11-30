// helmet/HelmetBridge.jsx — connects the MotoSafe app to the helmet's cloud assistant.
// ─────────────────────────────────────────────────────────────────────────────
// Put <HelmetBridge /> ONCE in app/_layout.jsx (inside <HelmetProvider>). It:
//   1. tells the server the phone's battery + location every 30 s (so the helmet can answer
//      "what's my phone battery?" and "where am I?"),
//   2. listens for what the rider asked through the helmet and does the phone actions:
//        "navigate to FAST NUCES"        → opens turn-by-turn directions (Google Maps, two-wheeler)
//        "stop navigation"               → onStopNavigation (if you pass one)
//        "call my emergency contact"     → phone call to the primary emergency contact
//        "send my location" / "SOS"      → SMS with a map link to the emergency contacts
//   3. shows a small banner with the question and the answer.
//
// Install once:  npx expo install expo-battery expo-location expo-sms
// Set the 3 values below (SERVER_URL, ACCESS_CODE, DEVICE_ID) — same as in the helmet firmware.
import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, Linking, Platform, AppState } from "react-native";
import * as Battery from "expo-battery";
import * as Location from "expo-location";
import * as SMS from "expo-sms";

// ── CONFIG ──
export const SERVER_URL = "https://motosafe-voice-backend.onrender.com";
export const ACCESS_CODE = "change-me-123";
export const DEVICE_ID = "helmet01";
const CONTEXT_EVERY_MS = 30000;

const H = { "x-access-code": ACCESS_CODE };

async function readPhoneContext(helmetConnected) {
  const ctx = {};
  try {
    const lvl = await Battery.getBatteryLevelAsync();
    const st = await Battery.getBatteryStateAsync();
    if (lvl >= 0) ctx.phone = { battery: Math.round(lvl * 100), pluggedIn: st === Battery.BatteryState.CHARGING || st === Battery.BatteryState.FULL };
  } catch (e) {}
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (perm.granted) {
      const pos = (await Location.getLastKnownPositionAsync({ maxAge: 120000 })) ||
                  (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      if (pos) ctx.loc = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    }
  } catch (e) {}
  if (typeof helmetConnected === "boolean") ctx.helmet = { connected: helmetConnected };
  return ctx;
}

function openDirections(query) {
  const q = encodeURIComponent(query);
  const nativeUrl = Platform.OS === "android" ? `google.navigation:q=${q}&mode=l` : `comgooglemaps://?daddr=${q}&directionsmode=driving`;
  const webUrl = `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=two-wheeler`;
  Linking.openURL(nativeUrl).catch(() => Linking.openURL(webUrl));
}

export default function HelmetBridge({
  contacts = [],                 // [{ name, phone, primary }] — your emergency contacts
  helmetConnected,               // optional: pass useHelmet().connected if you have it
  onNavigate,                    // optional: (query) => your own navigation screen; default opens Google Maps
  onStopNavigation,              // optional
  onConversation,                // optional: ({ transcript, reply, action }) => save to history
}) {
  const [banner, setBanner] = useState(null);
  const lastId = useRef(0);
  const alive = useRef(true);
  const props = useRef({}); props.current = { contacts, helmetConnected, onNavigate, onStopNavigation, onConversation };

  // 1) share phone context
  useEffect(() => {
    alive.current = true;
    Location.requestForegroundPermissionsAsync().catch(() => {});
    const post = async () => {
      try {
        const context = await readPhoneContext(props.current.helmetConnected);
        await fetch(`${SERVER_URL}/api/context`, { method: "POST", headers: { ...H, "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId: DEVICE_ID, context }) });
      } catch (e) {}
    };
    post();
    const t = setInterval(post, CONTEXT_EVERY_MS);
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") post(); });
    return () => { alive.current = false; clearInterval(t); sub.remove(); };
  }, []);

  // 2) receive helmet questions / commands (long-poll: the server answers as soon as something happens)
  useEffect(() => {
    let stop = false;
    (async () => {
      // start from "now": don't replay old commands
      try {
        const r = await fetch(`${SERVER_URL}/api/helmet/events?deviceId=${DEVICE_ID}&after=-1`, { headers: H });
        const j = await r.json(); lastId.current = j.last || 0;
      } catch (e) {}
      while (!stop && alive.current) {
        try {
          const r = await fetch(`${SERVER_URL}/api/helmet/events?deviceId=${DEVICE_ID}&after=${lastId.current}`, { headers: H });
          if (!r.ok) throw new Error(String(r.status));
          const j = await r.json();
          for (const ev of j.events || []) { lastId.current = Math.max(lastId.current, ev.id); handle(ev); }
        } catch (e) {
          await new Promise((ok) => setTimeout(ok, 5000));      // offline / server waking up → retry
        }
      }
    })();
    return () => { stop = true; };
  }, []);

  const handle = async (ev) => {
    const p = props.current;
    if (ev.kind === "conversation") {
      setBanner({ q: ev.transcript, a: ev.reply, at: Date.now() });
      if (p.onConversation) p.onConversation(ev);
      return;
    }
    if (ev.kind !== "action") return;
    const primary = p.contacts.find((c) => c.primary) || p.contacts[0];
    switch (ev.action) {
      case "navigate":
        if (p.onNavigate) p.onNavigate(ev.query); else openDirections(ev.query);
        break;
      case "stop_navigation":
        if (p.onStopNavigation) p.onStopNavigation();
        break;
      case "call_emergency":
        if (primary && primary.phone) Linking.openURL(`tel:${primary.phone.replace(/[^\d+]/g, "")}`);
        else setBanner({ q: ev.transcript, a: "No emergency contact saved in the app.", at: Date.now() });
        break;
      case "sos": {
        const ctx = await readPhoneContext();
        const where = ctx.loc ? `https://maps.google.com/?q=${ctx.loc.lat},${ctx.loc.lon}` : "location unavailable";
        const nums = p.contacts.map((c) => c.phone).filter(Boolean);
        if (nums.length && (await SMS.isAvailableAsync())) await SMS.sendSMSAsync(nums, `MotoSafe SOS: the rider asked for help. Location: ${where}`);
        break;
      }
      default: break;
    }
  };

  // banner disappears after 8 s
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 8000);
    return () => clearTimeout(t);
  }, [banner]);

  if (!banner) return null;
  return (
    <View pointerEvents="none" style={styles.wrap}>
      <View style={styles.card}>
        {!!banner.q && <Text style={styles.q} numberOfLines={2}>🪖 “{banner.q}”</Text>}
        {!!banner.a && <Text style={styles.a} numberOfLines={3}>{banner.a}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", top: 50, left: 12, right: 12, zIndex: 1000, elevation: 20 },
  card: { backgroundColor: "#0f172a", borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, borderLeftWidth: 4, borderLeftColor: "#2563eb" },
  q: { color: "#93c5fd", fontSize: 13, fontWeight: "700" },
  a: { color: "#fff", fontSize: 14, marginTop: 4 },
});
