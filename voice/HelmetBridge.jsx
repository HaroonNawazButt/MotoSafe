// voice/HelmetBridge.jsx — put once in app/_layout.jsx. See helmetLink.js and navVoice.js.
// Tap the arrow = repeat the next direction in the helmet.
// Shows nothing, except a small card while VOICE NAVIGATION is running (next direction + Stop).
// <HelmetBridge showNavCard={false} /> hides that card too.
import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Feather } from "@expo/vector-icons";
import { usePathname } from "expo-router";
import { useHelmetBridge } from "./helmetLink";
import { onNavState, stopNavigation } from "./navVoice";
import { getServer, HELMET_DEVICE_ID } from "./voiceApi";

async function repeatDirection(text) {            // say the next direction again (in the helmet, or on the phone)
  if (!text) return;
  try {
    const { url, code } = await getServer();
    await fetch(url + "/api/helmet/say", { method: "POST", headers: { "content-type": "application/json", ...(code ? { "x-access-code": code } : {}) },
      body: JSON.stringify({ deviceId: HELMET_DEVICE_ID, text, urgent: true }) });
  } catch (_) {}
}

const fmt = (m) => (m == null ? "" : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);
const icon = (kind = "") => (/left/.test(kind) ? "corner-up-left" : /right/.test(kind) ? "corner-up-right" : /uturn/.test(kind) ? "rotate-ccw" : "navigation");

export default function HelmetBridge({ showNavCard = true, ...props }) {
  useHelmetBridge(props);
  const [nav, setNav] = useState({ active: false });
  useEffect(() => onNavState(setNav), []);
  const path = usePathname();
  // the Navigation page shows its own, bigger direction card
  if (!showNavCard || !nav.active || /navigation-page/.test(path || "")) return null;
  const mins = nav.remainingS != null ? Math.max(1, Math.round(nav.remainingS / 60)) : null;
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <View style={styles.card}>
        <TouchableOpacity style={styles.iconBox} onPress={() => repeatDirection(nav.nextText)} accessibilityLabel="Repeat direction">
          <Feather name={nav.phase === "routing" ? "loader" : icon(nav.kind)} size={24} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.next} numberOfLines={2}>{nav.nextText || "Finding the route…"}</Text>
          <Text style={styles.sub} numberOfLines={1}>
            {nav.destination}{nav.remainingM != null ? `  ·  ${fmt(nav.remainingM)}` : ""}{mins ? `  ·  ${mins} min` : ""}
          </Text>
        </View>
        <TouchableOpacity style={styles.stop} onPress={() => stopNavigation()} accessibilityLabel="Stop navigation">
          <Feather name="x" size={18} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", top: 44, left: 12, right: 12, zIndex: 1000, elevation: 20 },
  card: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#166534", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10,
    shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 10 },
  iconBox: { width: 42, height: 42, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" },
  next: { color: "#fff", fontSize: 15, fontWeight: "800" },
  sub: { color: "#bbf7d0", fontSize: 12, marginTop: 2 },
  stop: { width: 34, height: 34, borderRadius: 10, backgroundColor: "rgba(239,68,68,0.9)", alignItems: "center", justifyContent: "center" },
});
