// app/voice-assistant.jsx
// MotoSafe AI Voice Assistant screen.
// Uses the existing phone audio, assistant state machine, backend API and live context.
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import BottomNav from "../components/BottomNav";
import { Feather, Ionicons } from "@expo/vector-icons";

import { usePhoneIO } from "../voice/phoneIO";
import { useLiveContext } from "../voice/liveContext";
import { useVoiceAssistant } from "../voice/useVoiceAssistant";
import {
  askText,
  askVoice,
  getServer,
  health,
  saveServer,
} from "../voice/voiceApi";
import { onHelmetConversation } from "../voice/helmetLink";

const STATUS_LABELS = {
  idle: "Ready to help",
  beeping: "Getting ready…",
  listening: "Listening… speak now",
  thinking: "Thinking…",
  speaking: "Speaking…",
};

export default function VoiceAssistantScreen() {
  const router = useRouter();
  const io = usePhoneIO();
  const liveContext = useLiveContext();
  const api = useMemo(() => ({ askText, askVoice }), []);
  const assistant = useVoiceAssistant({
    io,
    api,
    getContext: liveContext.get,
  });

  const [draft, setDraft] = useState("");
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [serverUrl, setServerUrl] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [serverStatus, setServerStatus] = useState("Checking server…");
  const [checkingServer, setCheckingServer] = useState(false);
  const scrollRef = useRef(null);

  const [keyboardVisible, setKeyboardVisible] = useState(false);

 useEffect(() => {
  const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
  const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

  const showSubscription = Keyboard.addListener(showEvent, () => {
    setKeyboardVisible(true);
  });

  const hideSubscription = Keyboard.addListener(hideEvent, () => {
    setKeyboardVisible(false);
  });

  return () => {
    showSubscription.remove();
    hideSubscription.remove();
  };
}, []);

  useEffect(() => {
    let active = true;
    getServer().then((server) => {
      if (!active) return;
      setServerUrl(server.url);
      setAccessCode(server.code);
    });
    health()
      .then((result) => {
        if (active) setServerStatus(result?.ok === false ? "Server needs configuration" : "Server reachable");
      })
      .catch(() => {
        if (active) setServerStatus("Server unavailable");
      });
    return () => { active = false; };
  }, []);

  // questions asked through the helmet button also appear here (the helmet speaks the answer itself)
  const addMessageRef = useRef(assistant.addMessage);
  addMessageRef.current = assistant.addMessage;
  useEffect(() => onHelmetConversation((ev) => {
    if (ev.transcript) addMessageRef.current("user", ev.transcript, "🪖 asked on the helmet");
    if (ev.reply) addMessageRef.current("bot", ev.reply, "spoken in the helmet");
  }), []);

  useEffect(() => {
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(timer);
  }, [assistant.messages]);

  const checkServer = async () => {
    setCheckingServer(true);
    try {
      const result = await health();
      setServerStatus(result?.ok === false ? "Server needs configuration" : "Server reachable");
      Alert.alert("Voice server", "The server responded successfully.");
    } catch (error) {
      setServerStatus("Server unavailable");
      Alert.alert("Voice server unavailable", error.message || "Could not reach the server.");
    } finally {
      setCheckingServer(false);
    }
  };

  const saveServerSettings = async () => {
    if (!serverUrl.trim()) {
      Alert.alert("Server address required", "Enter your MotoSafe Voice Lab server URL.");
      return;
    }
    try {
      await saveServer(serverUrl, accessCode);
      setSettingsVisible(false);
      setServerStatus("Settings saved — checking server…");
      await checkServer();
    } catch (error) {
      Alert.alert("Could not save settings", error.message || "Please try again.");
    }
  };

  const sendMessage = () => {
    const message = draft.trim();
    if (!message) return;
    setDraft("");
    assistant.sendText(message);
  };

  const isBusy = ["beeping", "listening", "thinking", "speaking"].includes(assistant.state);

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
     <KeyboardAvoidingView
  style={styles.flex}
  behavior={Platform.OS === "ios" ? "padding" : "height"}
  keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
>
        <View style={styles.header}>
    
          <TouchableOpacity style={styles.headerIcon} onPress={() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/dashboard");
    }
  }} accessibilityLabel="Go back">
            <Feather name="arrow-left" size={22} color="#111827" />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.title}>MotoSafe Assistant</Text>
            <Text style={styles.subtitle}>Your AI riding companion</Text>
          </View>
          <TouchableOpacity
            style={styles.headerIcon}
            onPress={() => setSettingsVisible((visible) => !visible)}
            accessibilityLabel="Voice server settings"
          >
            <Feather name="settings" size={21} color="#111827" />
          </TouchableOpacity>
        </View>

        {settingsVisible && (
          <View style={styles.settingsCard}>
            <Text style={styles.settingsTitle}>Voice server settings</Text>
            <Text style={styles.fieldLabel}>Server URL</Text>
            <TextInput
              value={serverUrl}
              onChangeText={setServerUrl}
              placeholder="https://your-voice-server.example"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={styles.field}
            />
            <Text style={styles.fieldLabel}>Access code (if configured)</Text>
            <TextInput
              value={accessCode}
              onChangeText={setAccessCode}
              placeholder="Optional access code"
              autoCapitalize="none"
              secureTextEntry
              style={styles.field}
            />
            <View style={styles.settingsActions}>
              <TouchableOpacity style={styles.secondaryButton} onPress={checkServer} disabled={checkingServer}>
                <Text style={styles.secondaryButtonText}>{checkingServer ? "Checking…" : "Test connection"}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primarySmallButton} onPress={saveServerSettings}>
                <Text style={styles.primarySmallButtonText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        <View style={styles.statusCard}>
          <View style={[styles.statusDot, assistant.state !== "idle" && styles.statusDotActive]} />
          <View style={styles.statusTextWrap}>
            <Text style={styles.statusTitle}>{STATUS_LABELS[assistant.state] || "Ready to help"}</Text>
            <Text style={styles.serverStatus}>{serverStatus}</Text>
          </View>
          {assistant.state !== "idle" && (
            <TouchableOpacity onPress={assistant.cancel} style={styles.cancelButton}>
              <Text style={styles.cancelButtonText}>Stop</Text>
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.messages}
          contentContainerStyle={styles.messagesContent}
          keyboardShouldPersistTaps="handled"
        >
          {assistant.messages.length === 0 ? (
            <View style={styles.welcomeCard}>
              <View style={styles.welcomeIcon}>
                <Ionicons name="chatbubble-ellipses" size={30} color="#2563eb" />
              </View>
              <Text style={styles.welcomeTitle}>How can I help you?</Text>
              <Text style={styles.welcomeText}>
                Tap the microphone and speak, or type a message. I can use your phone battery, helmet status and location when available.
              </Text>
              <View style={styles.suggestionRow}>
                <Text style={styles.suggestion}>“What's my phone battery?”</Text>
                <Text style={styles.suggestion}>“Is my helmet connected?”</Text>
              </View>
            </View>
          ) : (
            assistant.messages.map((message) => (
              <View
                key={message.id}
                style={[
                  styles.messageBubble,
                  message.kind === "user" ? styles.userBubble : styles.assistantBubble,
                  message.kind === "error" && styles.errorBubble,
                ]}
              >
                <Text style={[
                  styles.messageText,
                  message.kind === "user" && styles.userMessageText,
                  message.kind === "error" && styles.errorMessageText,
                ]}>{message.text}</Text>
                {!!message.meta && <Text style={styles.messageMeta}>{message.meta}</Text>}
              </View>
            ))
          )}
        </ScrollView>

       <View style={[
  styles.composerArea,
  keyboardVisible && styles.composerAreaKeyboard
]}>
          <View style={styles.composerRow}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Ask MotoSafe anything…"
              placeholderTextColor="#9ca3af"
              style={styles.messageInput}
              multiline
              maxLength={800}
              editable={!isBusy}
              onSubmitEditing={sendMessage}
              returnKeyType="send"
            />
            <TouchableOpacity
              style={[styles.sendButton, (!draft.trim() || isBusy) && styles.disabledButton]}
              onPress={sendMessage}
              disabled={!draft.trim() || isBusy}
              accessibilityLabel="Send message"
            >
              <Feather name="send" size={19} color="#fff" />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={[styles.micButton, assistant.state === "listening" && styles.micListening, isBusy && assistant.state !== "listening" && styles.micBusy]}
            onPress={assistant.press}
            accessibilityRole="button"
            accessibilityLabel={assistant.state === "listening" ? "Finish speaking" : "Start voice assistant"}
          >
            <Feather name={assistant.state === "listening" ? "check" : "mic"} size={23} color="#fff" />
            <Text style={styles.micButtonText}>
              {assistant.state === "listening" ? "Finish speaking" : assistant.state === "idle" ? "Tap to speak" : "Tap to interrupt / stop"}
            </Text>
          </TouchableOpacity>
          <View style={styles.footerActions}>
            <Text style={styles.footerHint}>Voice is processed by the MotoSafe server</Text>
            <TouchableOpacity onPress={assistant.clear}>
              <Text style={styles.clearText}>Clear chat</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
      {!keyboardVisible && <BottomNav active="assistant" />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#f3f6fb" },
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 18, paddingVertical: 12, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#e5e7eb" },
  headerIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center" },
  headerTitleWrap: { flex: 1, marginHorizontal: 12 },
  title: { fontSize: 18, fontWeight: "800", color: "#111827" },
  subtitle: { fontSize: 12, color: "#6b7280", marginTop: 2 },
  settingsCard: { margin: 14, padding: 14, backgroundColor: "#fff", borderRadius: 16, borderWidth: 1, borderColor: "#e5e7eb" },
  settingsTitle: { fontSize: 15, fontWeight: "800", color: "#111827", marginBottom: 10 },
  fieldLabel: { fontSize: 12, color: "#4b5563", fontWeight: "700", marginBottom: 5 },
  field: { borderWidth: 1, borderColor: "#d1d5db", borderRadius: 10, paddingHorizontal: 11, paddingVertical: 10, color: "#111827", marginBottom: 10, backgroundColor: "#fff" },
  settingsActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  secondaryButton: { borderWidth: 1, borderColor: "#2563eb", paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10 },
  secondaryButtonText: { color: "#2563eb", fontWeight: "700", fontSize: 12 },
  primarySmallButton: { backgroundColor: "#2563eb", paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  primarySmallButtonText: { color: "#fff", fontWeight: "700", fontSize: 12 },
  statusCard: { flexDirection: "row", alignItems: "center", marginHorizontal: 14, marginTop: 14, padding: 14, backgroundColor: "#fff", borderRadius: 15, borderWidth: 1, borderColor: "#e5e7eb" },
  statusDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#9ca3af", marginRight: 10 },
  statusDotActive: { backgroundColor: "#2563eb" },
  statusTextWrap: { flex: 1 },
  statusTitle: { color: "#111827", fontWeight: "800", fontSize: 14 },
  serverStatus: { color: "#6b7280", fontSize: 11, marginTop: 3 },
  cancelButton: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9, backgroundColor: "#fee2e2" },
  cancelButtonText: { color: "#b91c1c", fontWeight: "700", fontSize: 12 },
  messages: { flex: 1 },
  messagesContent: { padding: 16, paddingBottom: 16, flexGrow: 1 },
  welcomeCard: { flex: 1, minHeight: 300, alignItems: "center", justifyContent: "center", padding: 22 },
  welcomeIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: "#dbeafe", alignItems: "center", justifyContent: "center", marginBottom: 16 },
  welcomeTitle: { fontSize: 21, fontWeight: "800", color: "#111827", marginBottom: 8 },
  welcomeText: { textAlign: "center", color: "#6b7280", lineHeight: 21, fontSize: 13 },
  suggestionRow: { marginTop: 18, gap: 8, alignItems: "center" },
  suggestion: { fontSize: 12, color: "#2563eb", backgroundColor: "#dbeafe", paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, overflow: "hidden" },
  messageBubble: { maxWidth: "88%", padding: 13, borderRadius: 16, marginBottom: 11 },
  userBubble: { alignSelf: "flex-end", backgroundColor: "#2563eb", borderBottomRightRadius: 5 },
  assistantBubble: { alignSelf: "flex-start", backgroundColor: "#fff", borderBottomLeftRadius: 5, borderWidth: 1, borderColor: "#e5e7eb" },
  errorBubble: { backgroundColor: "#fef2f2", borderColor: "#fecaca" },
  messageText: { color: "#111827", fontSize: 14, lineHeight: 20 },
  userMessageText: { color: "#fff" },
  errorMessageText: { color: "#b91c1c" },
  messageMeta: { color: "#9ca3af", fontSize: 10, marginTop: 5 },
composerArea: {
  paddingHorizontal: 14,
  paddingTop: 10,
  paddingBottom: Platform.OS === "android" ? 78 : 76,
  backgroundColor: "#fff",
  borderTopWidth: 1,
  borderTopColor: "#e5e7eb"
},
  composerAreaKeyboard: { paddingBottom: 4 },
  composerRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  messageInput: { flex: 1, minHeight: 46, maxHeight: 100, borderRadius: 14, borderWidth: 1, borderColor: "#d1d5db", paddingHorizontal: 13, paddingVertical: 10, color: "#111827", backgroundColor: "#f9fafb" },
  sendButton: { width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "#2563eb" },
  disabledButton: { opacity: 0.4 },
  micButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 10, backgroundColor: "#2563eb", borderRadius: 15, paddingVertical: 14 },
  micListening: { backgroundColor: "#dc2626" },
  micBusy: { backgroundColor: "#64748b" },
  micButtonText: { color: "#fff", fontWeight: "800", fontSize: 14 },
  footerActions: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 9 },
  footerHint: { fontSize: 10, color: "#9ca3af" },
  clearText: { fontSize: 11, color: "#2563eb", fontWeight: "700" },
});
