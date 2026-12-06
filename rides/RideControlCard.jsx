// rides/RideControlCard.jsx — Start Ride / End Ride card for the Dashboard.
// Add it to app/dashboard.jsx with two lines:
//   import RideControlCard from "../rides/RideControlCard";
//   <RideControlCard />            (inside the ScrollView, e.g. under the helmet card)
import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from "react-native";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { onRideState, startRide, endRide } from "./rideTracker";

const clock = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};
const km = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

export default function RideControlCard({ style }) {
  const router = useRouter();
  const [ride, setRide] = useState({ active: false });
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const [message, setMessage] = useState("");

  useEffect(() => onRideState(setRide), []);

  // the timer on the card
  useEffect(() => {
    if (!ride.active) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [ride.active]);

  const onStart = async () => {
    setMessage("");
    setBusy(true);
    const r = await startRide({ source: "button" });
    setBusy(false);
    if (!r.ok) setMessage(r.error);
  };

  const finish = async () => {
    setBusy(true);
    const r = await endRide();
    setBusy(false);
    setMessage(r.saved ? `Ride saved: ${km(r.ride.distanceM)} in ${Math.max(1, Math.round(r.ride.durationS / 60))} min.` : r.reason);
  };

  const onEnd = () => {
    Alert.alert("End ride?", "The ride will be saved to your history.", [
      { text: "Keep riding", style: "cancel" },
      { text: "End ride", style: "destructive", onPress: finish },
    ]);
  };

  const elapsed = ride.active ? Math.round((Date.now() - ride.startedAt) / 1000) : 0;

  if (!ride.active) {
    return (
      <View style={[styles.card, style]}>
        <View style={styles.row}>
          <View style={styles.iconBox}>
            <MaterialCommunityIcons name="motorbike" size={24} color="#2563eb" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Ready to ride?</Text>
            <Text style={styles.sub}>Your route, time and safety events are saved to History.</Text>
          </View>
        </View>
        {message ? <Text style={styles.message}>{message}</Text> : null}
        <View style={styles.buttons}>
          <TouchableOpacity style={styles.startBtn} onPress={onStart} disabled={busy}>
            {busy ? <ActivityIndicator color="#fff" /> : (
              <>
                <Feather name="play" size={16} color="#fff" />
                <Text style={styles.startText}>Start Ride</Text>
              </>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.linkBtn} onPress={() => router.push("/history")}>
            <Text style={styles.linkText}>History</Text>
            <Feather name="chevron-right" size={16} color="#2563eb" />
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.card, styles.activeCard, style]}>
      <View style={styles.row}>
        <View style={[styles.iconBox, styles.activeIcon]}>
          <View style={styles.recDot} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            {ride.destination ? `Riding to ${ride.destination}` : "Ride in progress"}
          </Text>
          <Text style={styles.sub}>
            {ride.gpsOk ? "Recording your route" : "Waiting for GPS..."}
            {ride.source === "nav" ? " · ends with navigation" : ""}
          </Text>
        </View>
        <Text style={styles.timer}>{clock(elapsed)}</Text>
      </View>

      <View style={styles.stats}>
        <Stat icon="map-pin" value={km(ride.distanceM)} label="Distance" />
        <Stat icon="activity" value={ride.speedKmh != null ? `${ride.speedKmh}` : "--"} label="km/h" />
        <Stat icon="eye-off" value={`${ride.nods}`} label="Head nods" warn={ride.nods >= 3} />
        <Stat icon="alert-triangle" value={ride.accident ? "Yes" : "No"} label="Accident" warn={ride.accident} />
      </View>

      <TouchableOpacity style={styles.endBtn} onPress={onEnd} disabled={busy}>
        {busy ? <ActivityIndicator color="#ef4444" /> : (
          <>
            <Feather name="square" size={15} color="#ef4444" />
            <Text style={styles.endText}>End Ride</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

function Stat({ icon, value, label, warn }) {
  return (
    <View style={styles.stat}>
      <Feather name={icon} size={14} color={warn ? "#dc2626" : "#6b7280"} />
      <Text style={[styles.statValue, warn && { color: "#dc2626" }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#fff",
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    elevation: 2,
  },
  activeCard: { borderColor: "#2563eb", borderWidth: 1.5 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  iconBox: {
    width: 46, height: 46, borderRadius: 14, backgroundColor: "rgba(37,99,235,0.1)",
    justifyContent: "center", alignItems: "center",
  },
  activeIcon: { backgroundColor: "rgba(239,68,68,0.1)" },
  recDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: "#ef4444" },
  title: { fontSize: 16, fontWeight: "700", color: "#111827" },
  sub: { fontSize: 12, color: "#6b7280", marginTop: 2 },
  timer: { fontSize: 20, fontWeight: "800", color: "#111827", fontVariant: ["tabular-nums"] },
  message: { marginTop: 10, fontSize: 13, color: "#1e40af", fontWeight: "600" },
  buttons: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14 },
  startBtn: {
    flex: 1, flexDirection: "row", gap: 8, justifyContent: "center", alignItems: "center",
    backgroundColor: "#2563eb", borderRadius: 12, paddingVertical: 13,
  },
  startText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  linkBtn: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingVertical: 10 },
  linkText: { color: "#2563eb", fontWeight: "700", fontSize: 14 },
  stats: {
    flexDirection: "row", backgroundColor: "#f9fafb", borderRadius: 12, paddingVertical: 12, marginTop: 14,
  },
  stat: { flex: 1, alignItems: "center", gap: 3 },
  statValue: { fontSize: 16, fontWeight: "800", color: "#111827" },
  statLabel: { fontSize: 10, color: "#6b7280" },
  endBtn: {
    flexDirection: "row", gap: 8, justifyContent: "center", alignItems: "center", marginTop: 14,
    borderRadius: 12, paddingVertical: 12, borderWidth: 1.5, borderColor: "#fecaca", backgroundColor: "#fff",
  },
  endText: { color: "#ef4444", fontWeight: "700", fontSize: 15 },
});
