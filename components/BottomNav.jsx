import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";

const TABS = [
  { key: "dashboard", label: "Dashboard", route: "/dashboard", icon: "view-dashboard", library: "mci" },
  { key: "assistant", label: "Assistant", route: "/voice-assistant", icon: "mic", library: "feather" },
  { key: "navigation", label: "Navigation", route: "/navigation-page", icon: "navigate", library: "ion" },
  { key: "history", label: "History", route: "/history", icon: "activity", library: "feather" },
  { key: "contacts", label: "Contacts", route: "/contacts", icon: "users", library: "feather" },
];

export default function BottomNav({ active }) {
  const router = useRouter();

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
            {icon}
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
