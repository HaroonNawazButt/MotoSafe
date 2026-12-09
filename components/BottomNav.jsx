import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { ref, onValue } from "firebase/database";
import { db, authReady } from "../config/firebaseConfig";

const TABS = [
  { key: "dashboard", label: "Dashboard", route: "/dashboard", icon: "view-dashboard", library: "mci" },
  { key: "assistant", label: "Assistant", route: "/voice-assistant", icon: "mic", library: "feather" },
  { key: "navigation", label: "Navigation", route: "/navigation-page", icon: "navigate", library: "ion" },
  { key: "lane", label: "Lane", route: "/lane-change", icon: "road-variant", library: "mci" },
  { key: "history", label: "History", route: "/history", icon: "activity", library: "feather" },
  { key: "contacts", label: "Contacts", route: "/contacts", icon: "users", library: "feather" },
];

// Live lane status so the Lane tab can show a badge from any screen.
function useLaneStatus() {
  const [lane, setLane] = useState("normal");
  useEffect(() => {
    let off = () => { };
    let cancelled = false;
    authReady
      .then(() => {
        if (cancelled) return;
        off = onValue(ref(db, "helmet/lane"), (snap) => {
          const v = snap.val();
          const raw = typeof v === "object" && v !== null ? v.status ?? v.value : v;
          setLane(String(raw ?? "normal").trim().toLowerCase().replace(/[\s-]+/g, "_"));
        });
      })
      .catch(() => { });
    return () => {
      cancelled = true;
      off();
    };
  }, []);
  return lane;
}

export default function BottomNav({ active }) {
  const router = useRouter();
  const lane = useLaneStatus();
  const badge =
    lane === "sharp_left" || lane === "sharp_right" ? "#ef4444"
      : lane === "left" || lane === "right" ? "#f59e0b"
        : lane === "head_turn_left" || lane === "head_turn_right" ? "#2563eb"
          : null;

  return (
    <View style={styles.bottomNav}>
      {TABS.map((tab) => {
        const selected = active === tab.key;
        const color = selected ? "#2563eb" : "#6b7280";
        let icon;
        if (tab.library === "mci") {
          icon = <MaterialCommunityIcons name={tab.icon} size={23} color={color} />;
        } else if (tab.library === "ion") {
          icon = <Ionicons name={tab.icon} size={23} color={color} />;
        } else {
          icon = <Feather name={tab.icon} size={22} color={color} />;
        }

        return (
          <TouchableOpacity
            key={tab.key}
            style={styles.navItem}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={tab.label}
            onPress={() => {
              if (!selected) router.replace(tab.route);
            }}
          >
            <View>
              {icon}
              {tab.key === "lane" && badge && <View style={[styles.badge, { backgroundColor: badge }]} />}
            </View>
            <Text style={selected ? styles.activeNavText : styles.navText} numberOfLines={1}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bottomNav: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 50,
    elevation: 12,
    backgroundColor: "#fff",
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingHorizontal: 3,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderColor: "#e5e7eb",
  },
  navItem: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 3,
  },
  badge: {
    position: "absolute",
    top: -2,
    right: -5,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: "#fff",
  },
  activeNavText: {
    color: "#2563eb",
    fontSize: 10,
    fontWeight: "700",
    marginTop: 4,
  },
  navText: {
    color: "#6b7280",
    fontSize: 10,
    fontWeight: "500",
    marginTop: 4,
  },
});