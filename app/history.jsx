import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
  RefreshControl,
  ActivityIndicator,
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";

import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import BottomNav from "../components/BottomNav";
import { loadRides, deleteRide, onRideState } from "../rides/rideTracker";
import RouteMini from "../rides/RouteMini";

const fmt = (d) =>
  d.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

// ── Saved rides (Firebase users/{uid}/rides) → what the cards show ─────────────

const STATUS_STYLE = {
  Safe: { statusColor: "#10b981", statusBg: "rgba(16,185,129,0.1)" },
  Warning: { statusColor: "#f59e0b", statusBg: "rgba(245,158,11,0.1)" },
  Alert: { statusColor: "#ef4444", statusBg: "rgba(239,68,68,0.1)" },
};

const clockTime = (ms) =>
  new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

const durationText = (s) => {
  const min = Math.max(1, Math.round((s || 0) / 60));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)}h ${min % 60}m`;
};

const toCard = (r) => {
  const status = STATUS_STYLE[r.status] ? r.status : "Safe";
  return {
    ...r,
    date: new Date(r.startedAt || Date.now()),
    title: r.title || "Ride",
    time: `${clockTime(r.startedAt)} - ${clockTime(r.endedAt || r.startedAt)}`,
    status,
    ...STATUS_STYLE[status],
    distance: `${((r.distanceM || 0) / 1000).toFixed(1)} km`,
    duration: durationText(r.durationS),
    speed: `${Math.round(r.avgSpeedKmh || 0)} km/h`,
    nods: r.nods || 0,
    harshTurns: r.harshTurns || 0,
    accident: r.accident === true,
  };
};

// ── Helpers ──────────────────────────────────────────────────────────────────

const isSameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

const startOfWeek = (d) => {
  const s = new Date(d);
  s.setDate(d.getDate() - d.getDay()); // Sunday
  s.setHours(0, 0, 0, 0);
  return s;
};

const startOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);

const getDateLabel = (date) => {
  const today = new Date();
  if (isSameDay(date, today)) return "Today";
  if (isSameDay(date, daysAgo(1))) return "Yesterday";
  return fmt(date);
};

const filterRides = (allRides, tab) => {
  const now = new Date();
  if (tab === "This week") {
    const weekStart = startOfWeek(now);
    return allRides.filter((r) => r.date >= weekStart);
  }
  if (tab === "This month") {
    const monthStart = startOfMonth(now);
    return allRides.filter((r) => r.date >= monthStart);
  }
  return allRides; // "All rides"
};

// Group rides by date label preserving order
const groupRides = (rides) => {
  const groups = [];
  const seen = {};
  rides.forEach((ride) => {
    const label = getDateLabel(ride.date);
    if (!seen[label]) {
      seen[label] = true;
      groups.push({ label, rides: [] });
    }
    groups[groups.length - 1].rides.push(ride);
  });
  return groups;
};

// ── Summary totals ────────────────────────────────────────────────────────────

const parsekm = (s) => parseFloat(s.replace(" km", "").replace(",", ""));

const getSummary = (rides) => {
  const totalKm = rides.reduce((acc, r) => acc + parsekm(r.distance), 0);
  const totalMin = rides.reduce((acc, r) => {
    const m = r.duration.match(/(\d+)h\s*(\d+)m|(\d+)\s*min|(\d+)h/);
    if (!m) return acc;
    if (m[1]) return acc + parseInt(m[1]) * 60 + parseInt(m[2] || 0);
    if (m[3]) return acc + parseInt(m[3]);
    if (m[4]) return acc + parseInt(m[4]) * 60;
    return acc;
  }, 0);
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return {
    count: rides.length,
    distance:
      totalKm >= 1000
        ? `${(totalKm / 1000).toFixed(1)}k km`
        : `${totalKm.toFixed(0)} km`,
    time: hrs > 0 ? (mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`) : `${mins}m`,
  };
};

// ── Component ─────────────────────────────────────────────────────────────────

export default function HistoryPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState("All rides");
  const [rides, setRides] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const list = await loadRides();
      setRides(list.map(toCard));
      setError("");
    } catch (e) {
      setError("Could not load your rides. Check your internet and pull down to retry.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // reload when the screen opens, and right after a ride is saved
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  useEffect(() => onRideState((st) => { if (st.lastResult === "saved") refresh(); }), [refresh]);

  const handleDelete = (ride) => {
    Alert.alert("Delete ride?", `Remove "${ride.title}" from your history?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setSelected(null);
          try {
            await deleteRide(ride.id);
            setRides((list) => list.filter((r) => r.id !== ride.id));
          } catch (e) {
            Alert.alert("Not deleted", "Please check your internet and try again.");
          }
        },
      },
    ]);
  };

  const filtered = filterRides(rides, activeTab);
  const grouped = groupRides(filtered);
  const summary = getSummary(filtered);

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.headerLeft}>
            <TouchableOpacity onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={24} color="#111827" />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Ride History</Text>
          </View>
          <TouchableOpacity>
            <Feather name="sliders" size={20} color="#6b7280" />
          </TouchableOpacity>
        </View>

        {/* Dynamic Stats */}
        <View style={styles.summaryContainer}>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryValue}>{summary.count}</Text>
            <Text style={styles.summaryLabel}>Total rides</Text>
          </View>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryValue}>{summary.distance}</Text>
            <Text style={styles.summaryLabel}>Total distance</Text>
          </View>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryValue}>{summary.time}</Text>
            <Text style={styles.summaryLabel}>Total time</Text>
          </View>
        </View>
      </View>

      {/* Filter Tabs — NOT inside ScrollView to stay fixed */}
      <View style={styles.tabsWrapper}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsContent}
        >
          {["All rides", "This week", "This month"].map((tab) => (
            <TouchableOpacity
              key={tab}
              style={[
                styles.tabButton,
                activeTab === tab && styles.activeTabButton,
              ]}
              onPress={() => setActiveTab(tab)}
            >
              <Text
                style={[
                  styles.tabText,
                  activeTab === tab && styles.activeTabText,
                ]}
              >
                {tab}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Ride List */}
      <ScrollView
        style={styles.listScroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              refresh();
            }}
            colors={["#2563eb"]}
          />
        }
      >
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        {loading ? (
          <View style={styles.emptyState}>
            <ActivityIndicator size="large" color="#2563eb" />
          </View>
        ) : grouped.length === 0 ? (
          <View style={styles.emptyState}>
            <Feather name="inbox" size={40} color="#d1d5db" />
            <Text style={styles.emptyText}>No rides found</Text>
            {rides.length === 0 && (
              <Text style={styles.emptySubText}>
                Press Start Ride on the Dashboard, or start voice navigation, and your rides will appear here.
              </Text>
            )}
          </View>
        ) : (
          grouped.map((group) => (
            <View key={group.label}>
              <Text style={styles.dayLabel}>{group.label}</Text>
              {group.rides.map((ride, i) => (
                <RideCard key={ride.id || i} ride={ride} onDetails={() => setSelected(ride)} />
              ))}
            </View>
          ))
        )}
      </ScrollView>

      <RideDetails ride={selected} onClose={() => setSelected(null)} onDelete={handleDelete} />

      <BottomNav active="history" />
    </SafeAreaView>
  );
}

// ── RideCard sub-component ────────────────────────────────────────────────────

function RideCard({ ride, onDetails }) {
  return (
    <View style={styles.rideCard}>
      {/* Card Header */}
      <View style={styles.rideHeader}>
        <View style={styles.rideHeaderLeft}>
          <View style={styles.rideTitleRow}>
            <Feather name="clock" size={16} color="#2563eb" style={styles.rideTitleIcon} />
            <Text style={styles.rideTitle}>{ride.title}</Text>
          </View>
          <Text style={styles.rideTime}>{ride.time}</Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: ride.statusBg }]}>
          <Text style={[styles.statusText, { color: ride.statusColor }]}>
            {ride.status}
          </Text>
        </View>
      </View>

      {/* Stats */}
      <View style={styles.statsBox}>
        <View style={styles.statItem}>
          <Ionicons name="navigate" size={14} color="#6b7280" />
          <Text style={styles.statLabel}>Distance</Text>
          <Text style={styles.statValue}>{ride.distance}</Text>
        </View>
        <View style={styles.statItem}>
          <Feather name="clock" size={14} color="#6b7280" />
          <Text style={styles.statLabel}>Duration</Text>
          <Text style={styles.statValue}>{ride.duration}</Text>
        </View>
        <View style={styles.statItem}>
          <Feather name="activity" size={14} color="#6b7280" />
          <Text style={styles.statLabel}>Avg Speed</Text>
          <Text style={styles.statValue}>{ride.speed}</Text>
        </View>
      </View>

      {/* Safety Alerts */}
      <View style={styles.alertSection}>
        <Text style={styles.alertTitle}>Safety alerts</Text>
        <View style={styles.alertRow}>
          <View style={styles.alertYellow}>
            <Feather name="eye-off" size={14} color="#d97706" />
            <Text style={styles.yellowText}>{ride.nods} nods</Text>
          </View>
          <View style={styles.alertBlue}>
            <MaterialCommunityIcons name="radar" size={14} color="#2563eb" />
            <Text style={styles.blueText}>{ride.harshTurns} harsh turns</Text>
          </View>
          <View style={ride.accident ? styles.alertRed : styles.alertGreen}>
            <Feather name="shield" size={14} color={ride.accident ? "#dc2626" : "#059669"} />
            <Text style={ride.accident ? styles.redText : styles.greenText}>
              {ride.accident ? "Accident" : "No accident"}
            </Text>
          </View>
        </View>
      </View>

      {/* Details Button */}
      <TouchableOpacity
        style={styles.detailsButton}
        onPress={onDetails}
      >
        <Text style={styles.detailsText}>View details</Text>
        <Ionicons name="chevron-forward" size={16} color="#2563eb" />
      </TouchableOpacity>
    </View>
  );
}

// ── RideDetails: everything saved for one ride ─────────────────────────────────

function DetailRow({ icon, label, value, warn }) {
  return (
    <View style={styles.detailRow}>
      <Feather name={icon} size={16} color={warn ? "#dc2626" : "#6b7280"} />
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, warn && { color: "#dc2626" }]}>{value}</Text>
    </View>
  );
}

function RideDetails({ ride, onClose, onDelete }) {
  if (!ride) return null;
  const day = ride.date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalSheet}>
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>{ride.title}</Text>
              <Text style={styles.rideTime}>{day}</Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={24} color="#6b7280" />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <RouteMini points={ride.route} accidentAt={ride.accidentAt} />
            <Text style={styles.legend}>Green = start · Red = end{ride.accidentAt ? " · Red ring = accident" : ""}</Text>

            <Text style={styles.detailSection}>Trip</Text>
            <DetailRow icon="play-circle" label="Started" value={`${clockTime(ride.startedAt)}${ride.startPlace ? ` · ${ride.startPlace}` : ""}`} />
            <DetailRow icon="stop-circle" label="Ended" value={`${clockTime(ride.endedAt || ride.startedAt)}${ride.endPlace ? ` · ${ride.endPlace}` : ""}`} />
            {ride.destination ? <DetailRow icon="navigation" label="Navigated to" value={ride.destination} /> : null}
            <DetailRow icon="clock" label="Total ride time" value={ride.duration} />
            <DetailRow icon="map-pin" label="Distance" value={ride.distance} />
            <DetailRow icon="activity" label="Average speed" value={ride.speed} />
            <DetailRow icon="zap" label="Top speed" value={`${Math.round(ride.maxSpeedKmh || 0)} km/h`} />

            <Text style={styles.detailSection}>Safety</Text>
            <DetailRow icon="eye-off" label="Head nods" value={`${ride.nods}`} warn={ride.nods >= 3} />
            <DetailRow icon="moon" label="Drowsiness alerts" value={`${ride.drowsyAlerts || 0}`} warn={(ride.drowsyAlerts || 0) > 0} />
            <DetailRow icon="corner-up-right" label="Harsh turns" value={`${ride.harshTurns}`} warn={ride.harshTurns > 0} />
            <DetailRow
              icon="alert-triangle"
              label="Accident detected"
              value={ride.accident
                ? `Yes${ride.maxImpactG ? ` · ${ride.maxImpactG} g` : ""}${ride.accidentAt && ride.accidentAt.time ? ` · ${clockTime(ride.accidentAt.time)}` : ""}${ride.accidentAt && ride.accidentAt.simulated ? " (test)" : ""}`
                : "No"}
              warn={ride.accident}
            />
            <DetailRow icon="shield" label="Overall" value={ride.status} warn={ride.status === "Alert"} />
            <DetailRow icon="wifi" label="Helmet connected" value={ride.helmetConnected ? "Yes" : "No"} />

            <TouchableOpacity style={styles.deleteRideButton} onPress={() => onDelete(ride)}>
              <Feather name="trash-2" size={16} color="#ef4444" />
              <Text style={styles.deleteRideText}>Delete ride</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f9fafb" },

  header: {
    backgroundColor: "#fff",
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderColor: "#e5e7eb",
  },
  headerTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  headerTitle: { fontSize: 24, fontWeight: "700", color: "#111827" },

  summaryContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 20,
  },
  summaryItem: { alignItems: "center", flex: 1 },
  summaryValue: { fontSize: 22, fontWeight: "700", color: "#111827" },
  summaryLabel: { fontSize: 12, color: "#6b7280", marginTop: 4 },

  // Tabs fixed below header
  tabsWrapper: {
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderColor: "#e5e7eb",
  },
  tabsContent: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    flexDirection: "row",
  },
  tabButton: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    backgroundColor: "#f3f4f6",
    borderRadius: 10,
    marginRight: 10,
  },
  activeTabButton: { backgroundColor: "#2563eb" },
  tabText: { color: "#6b7280", fontWeight: "600", fontSize: 13 },
  activeTabText: { color: "#fff" },

  // Scroll list takes remaining space
  listScroll: { flex: 1 },
  listContent: { padding: 20, paddingBottom: 100 },

  emptyState: { alignItems: "center", marginTop: 60, gap: 12 },
  emptyText: { color: "#9ca3af", fontSize: 15, fontWeight: "600" },
  emptySubText: { color: "#9ca3af", fontSize: 13, textAlign: "center", paddingHorizontal: 30 },
  errorText: { color: "#b91c1c", fontSize: 13, fontWeight: "600", marginBottom: 12 },

  dayLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: "#6b7280",
    marginBottom: 10,
    marginTop: 8,
  },

  rideCard: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 16,
    marginBottom: 18,
  },
  rideHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 16,
  },
  rideHeaderLeft: { flex: 1, minWidth: 0 },
  rideTitleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 4,
  },
  rideTitleIcon: { marginTop: 3 },
  rideTitle: {
    flex: 1,
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "700",
    color: "#111827",
    lineHeight: 22,
  },
  rideTime: { color: "#6b7280", fontSize: 13 },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    flexShrink: 0,
    alignSelf: "flex-start",
  },
  statusText: { fontSize: 12, fontWeight: "700" },

  statsBox: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: "#f9fafb",
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  statItem: { flex: 1 },
  statLabel: { fontSize: 11, color: "#6b7280", marginTop: 5 },
  statValue: {
    fontSize: 15,
    fontWeight: "700",
    color: "#111827",
    marginTop: 5,
  },

  alertSection: { marginBottom: 16 },
  alertTitle: { fontSize: 12, color: "#6b7280", marginBottom: 10 },
  alertRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },

  alertRed: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    borderRadius: 8,
  },
  alertYellow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: "#fffbeb",
    borderWidth: 1,
    borderColor: "#fde68a",
    borderRadius: 8,
  },
  alertBlue: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    borderRadius: 8,
  },
  alertGreen: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: "#ecfdf5",
    borderWidth: 1,
    borderColor: "#a7f3d0",
    borderRadius: 8,
  },
  greenText: { color: "#065f46", fontWeight: "700", fontSize: 12 },
  redText: { color: "#991b1b", fontWeight: "700", fontSize: 12 },
  yellowText: { color: "#92400e", fontWeight: "700", fontSize: 12 },
  blueText: { color: "#1e40af", fontWeight: "700", fontSize: 12 },

  detailsButton: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    borderWidth: 1.5,
    borderColor: "#e5e7eb",
    backgroundColor: "#f9fafb",
    borderRadius: 12,
    paddingVertical: 13,
  },
  detailsText: { color: "#2563eb", fontWeight: "700", fontSize: 14 },

  // Ride details sheet
  modalOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" },
  modalSheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 30,
    maxHeight: "90%",
  },
  modalHeader: { flexDirection: "row", alignItems: "flex-start", marginBottom: 14, gap: 10 },
  modalTitle: { fontSize: 19, fontWeight: "700", color: "#111827", marginBottom: 2 },
  legend: { fontSize: 11, color: "#6b7280", marginTop: 6 },
  detailSection: {
    fontSize: 12,
    fontWeight: "700",
    color: "#6b7280",
    textTransform: "uppercase",
    marginTop: 18,
    marginBottom: 4,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  detailLabel: { flex: 1, fontSize: 14, color: "#374151" },
  detailValue: { fontSize: 14, fontWeight: "700", color: "#111827", maxWidth: "60%", textAlign: "right" },
  deleteRideButton: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    marginTop: 20,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#fecaca",
  },
  deleteRideText: { color: "#ef4444", fontWeight: "700", fontSize: 14 },
});
