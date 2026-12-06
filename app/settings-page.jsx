import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Feather, Ionicons } from "@expo/vector-icons";
import BottomNav from "../components/BottomNav";

// ── Child modals ──
import ProfileEditModal from "./settings-components/ProfileEditModal";
import SecurityModal from "./settings-components/SecurityModal";
import HelmetDeviceModal from "./settings-components/HelmetDeviceModal";
import CalibrationModal from "./settings-components/CalibrationModal";
import NotificationSettingsModal from "./settings-components/NotificationSettingsModal";
import LanguageModal from "./settings-components/LanguageModal";
import PrivacyModal from "./settings-components/PrivacyModal";
import HelpSupportModal from "./settings-components/HelpSupportModal";
import { getProfile, saveProfile, logOut, currentUser } from "../auth/authService";

export default function SettingsPage() {
  const router = useRouter();

  // ── Profile state: the logged-in rider's account (updated by ProfileEditModal) ──
  const u = currentUser();
  const [profile, setProfile] = useState({
    name: (u && u.displayName) || "Rider",
    email: (u && u.email) || "",
    phone: "",
  });

  useEffect(() => {
    getProfile()
      .then((p) => p && setProfile(p))
      .catch((e) => console.log("Load profile error:", e.message));
  }, []);

  const handleProfileSave = async (data) => {
    // show the change straight away, then save it to the account
    setProfile((prev) => ({ ...prev, name: data.name ?? prev.name, phone: data.phone ?? prev.phone }));
    try {
      const saved = await saveProfile({ name: data.name, phone: data.phone });
      if (saved) setProfile(saved);
      if (data.email && data.email.trim().toLowerCase() !== (profile.email || "").toLowerCase()) {
        Alert.alert("Email not changed", "Your login email stays the same. Name and phone were saved.");
      }
    } catch (e) {
      Alert.alert("Not saved", "Could not save your profile. Please check your internet.");
    }
  };

  const handleLogout = async () => {
    try {
      await logOut();
    } catch (e) {
      console.log("Logout error:", e.message);
    }
    router.replace("/");
  };

  // ── Language label (updated by LanguageModal) ──
  const [languageLabel, setLanguageLabel] = useState("English (US)");

  // ── Modal visibility ──
  const [modals, setModals] = useState({
    profile: false,
    security: false,
    helmet: false,
    calibration: false,
    notifications: false,
    language: false,
    privacy: false,
    help: false,
  });

  const openModal = (key) =>
    setModals((prev) => ({ ...prev, [key]: true }));

  const closeModal = (key) =>
    setModals((prev) => ({ ...prev, [key]: false }));

  // ── Avatar initials helper ──
  const initials = (profile.name || "R")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  // ── Settings sections ──
  const settingsSections = [
    {
      title: "Account",
      items: [
        {
          icon: "user",
          name: "Profile settings",
          subtitle: "Manage your personal information",
          action: () => openModal("profile"),
        },
        {
          icon: "lock",
          name: "Security",
          subtitle: "Password and authentication",
          action: () => openModal("security"),
        },
      ],
    },
    {
      title: "Device",
      items: [
        {
          icon: "shield",
          name: "Helmet device",
          subtitle: "MotoSafe Pro X1 • Connected",
          action: () => openModal("helmet"),
        },
        {
          icon: "settings",
          name: "Sensor calibration",
          subtitle: "Adjust helmet sensors",
          action: () => openModal("calibration"),
        },
      ],
    },
    {
      title: "Preferences",
      items: [
        {
          icon: "bell",
          name: "Notifications",
          subtitle: "Alerts and reminders",
          action: () => openModal("notifications"),
        },
        {
          icon: "globe",
          name: "Language",
          subtitle: languageLabel,
          action: () => openModal("language"),
        },
        {
          icon: "shield",
          name: "Privacy",
          subtitle: "Data and permissions",
          action: () => openModal("privacy"),
        },
      ],
    },
    {
      title: "About",
      items: [
        {
          icon: "help-circle",
          name: "Help & support",
          subtitle: "FAQs and contact us",
          action: () => openModal("help"),
        },
        {
          icon: "info",
          name: "About Moto Safe",
          subtitle: "Version 2.4.1",
          action: () =>
            Alert.alert(
              "About MotoSafe",
              "MotoSafe v2.4.1\nBuilt for rider safety.\n\nFYP Project — FAST NUCES"
            ),
        },
      ],
    },
  ];

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 }}
      >
        {/* ── Header ── */}
        <View style={styles.header}>
          <View style={styles.headerTop}>
            <TouchableOpacity onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={24} color="#111827" />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Settings</Text>
          </View>

          {/* Profile Card */}
          <View style={styles.profileCard}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.profileName}>{profile.name}</Text>
              <Text style={styles.profileEmail}>{profile.email}</Text>
            </View>
            <TouchableOpacity
              style={styles.editProfileButton}
              onPress={() => openModal("profile")}
            >
              <Feather name="edit-2" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>

        {/* ── Settings Sections ── */}
        {settingsSections.map((section, sectionIndex) => (
          <View key={sectionIndex}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <View style={styles.sectionCard}>
              {section.items.map((item, index) => (
                <TouchableOpacity
                  key={index}
                  style={[
                    styles.settingItem,
                    index !== section.items.length - 1 && styles.borderBottom,
                  ]}
                  onPress={item.action}
                >
                  <View style={styles.iconBox}>
                    <Feather name={item.icon} size={20} color="#2563eb" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingTitle}>{item.name}</Text>
                    <Text style={styles.settingSubtitle}>{item.subtitle}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color="#d1d5db" />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        {/* ── Logout ── */}
        <View style={styles.logoutContainer}>
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={() =>
              Alert.alert(
                "Logout",
                "Are you sure you want to logout?",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Logout",
                    style: "destructive",
                    onPress: handleLogout,
                  },
                ]
              )
            }
          >
            <Feather name="log-out" size={20} color="#ef4444" />
            <Text style={styles.logoutText}>Logout</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <BottomNav />

      {/* ════════════ Modals ════════════ */}
      <ProfileEditModal
        visible={modals.profile}
        onClose={() => closeModal("profile")}
        profile={profile}
        onSave={handleProfileSave}
      />

      <SecurityModal
        visible={modals.security}
        onClose={() => closeModal("security")}
      />

      <HelmetDeviceModal
        visible={modals.helmet}
        onClose={() => closeModal("helmet")}
      />

      <CalibrationModal
        visible={modals.calibration}
        onClose={() => closeModal("calibration")}
      />

      <NotificationSettingsModal
        visible={modals.notifications}
        onClose={() => closeModal("notifications")}
      />

      <LanguageModal
        visible={modals.language}
        onClose={() => closeModal("language")}
        onSelect={(lang) => setLanguageLabel(lang.label)}
      />

      <PrivacyModal
        visible={modals.privacy}
        onClose={() => closeModal("privacy")}
      />

      <HelpSupportModal
        visible={modals.help}
        onClose={() => closeModal("help")}
      />
    </SafeAreaView>
  );
}

// ─────────────────────────────────────────
//  Styles — unchanged from original design
// ─────────────────────────────────────────
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f9fafb",
  },
  header: {
    backgroundColor: "#fff",
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 20,
    marginBottom: 12,
  },
  headerTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: 20,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: "700",
    color: "#111827",
  },
  profileCard: {
    backgroundColor: "#2563eb",
    borderRadius: 18,
    padding: 18,
    flexDirection: "row",
    alignItems: "center",
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 100,
    backgroundColor: "rgba(255,255,255,0.2)",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 14,
  },
  avatarText: {
    color: "#fff",
    fontSize: 24,
    fontWeight: "700",
  },
  profileName: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 4,
  },
  profileEmail: {
    color: "rgba(255,255,255,0.9)",
    fontSize: 13,
  },
  editProfileButton: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.2)",
    justifyContent: "center",
    alignItems: "center",
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#6b7280",
    marginHorizontal: 20,
    marginBottom: 10,
    marginTop: 10,
    textTransform: "uppercase",
  },
  sectionCard: {
    backgroundColor: "#fff",
    marginBottom: 16,
  },
  settingItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  borderBottom: {
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: "rgba(37,99,235,0.1)",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 14,
  },
  settingTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#111827",
    marginBottom: 3,
  },
  settingSubtitle: {
    fontSize: 13,
    color: "#6b7280",
  },
  logoutContainer: {
    paddingHorizontal: 20,
    marginTop: 10,
  },
  logoutButton: {
    backgroundColor: "#fff",
    borderWidth: 1.5,
    borderColor: "#fecaca",
    borderRadius: 14,
    paddingVertical: 16,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  logoutText: {
    color: "#ef4444",
    fontWeight: "700",
    fontSize: 15,
  },
});