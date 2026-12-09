import { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, Animated, Vibration, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { ref, onValue } from "firebase/database";
import { db, authReady } from "../config/firebaseConfig";
import BottomNav from "../components/BottomNav";

const LANE_PATH = "helmet/lane";

const STATES = {
    normal: { label: "Straight", offset: 0, head: 0, color: "#16a34a", icon: "arrow-up", sub: "Riding straight" },
    left: { label: "Left", offset: -1, head: 0, color: "#f59e0b", icon: "arrow-back", sub: "Gradual lane change" },
    right: { label: "Right", offset: 1, head: 0, color: "#f59e0b", icon: "arrow-forward", sub: "Gradual lane change" },
    sharp_left: { label: "Sharp Left", offset: -2, head: 0, color: "#ef4444", icon: "arrow-back-circle", sub: "Sharp lane change detected" },
    sharp_right: { label: "Sharp Right", offset: 2, head: 0, color: "#ef4444", icon: "arrow-forward-circle", sub: "Sharp lane change detected" },
    head_turn_left: { label: "Head Turn Left", offset: 0, head: -1, color: "#2563eb", icon: "eye", sub: "Rider is looking left" },
    head_turn_right: { label: "Head Turn Right", offset: 0, head: 1, color: "#2563eb", icon: "eye", sub: "Rider is looking right" },
};

const normalize = (v) => {
    const raw = typeof v === "object" && v !== null ? v.status ?? v.value : v;
    const key = String(raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    return STATES[key] ? key : "normal";
};

export default function LaneChange() {
    const [status, setStatus] = useState("normal");
    const [connected, setConnected] = useState(false);
    const [history, setHistory] = useState([]);
    const offset = useRef(new Animated.Value(0)).current;
    const lastStatus = useRef("normal");

    useEffect(() => {
        let offConn = () => { };
        let offLane = () => { };
        let cancelled = false;

        authReady
            .then(() => {
                if (cancelled) return;
                offConn = onValue(ref(db, ".info/connected"), (s) => setConnected(!!s.val()));
                offLane = onValue(
                    ref(db, LANE_PATH),
                    (snap) => {
                        const next = normalize(snap.val());
                        setStatus(next);
                        if (next !== lastStatus.current) {
                            lastStatus.current = next;
                            setHistory((h) => [{ key: String(Date.now()), status: next, time: new Date() }, ...h].slice(0, 10));
                            if (next.startsWith("sharp")) Vibration.vibrate([0, 400, 150, 400]);
                        }
                    },
                    (err) => console.log("[Lane] read error:", err.code, err.message)
                );
            })
            .catch((e) => console.log("[Lane] auth failed:", e.message));

        return () => {
            cancelled = true;
            offConn();
            offLane();
        };
    }, []);

    useEffect(() => {
        Animated.spring(offset, { toValue: STATES[status].offset, useNativeDriver: true, friction: 6 }).start();
    }, [status]);

    const s = STATES[status];
    const translateX = offset.interpolate({ inputRange: [-2, 2], outputRange: [-110, 110] });
    const rotate = offset.interpolate({ inputRange: [-2, 2], outputRange: ["-25deg", "25deg"] });

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <ScrollView contentContainerStyle={styles.content}>
                <View style={styles.header}>
                    <Text style={styles.title}>Lane Change</Text>
                    <View style={styles.live}>
                        <View style={[styles.dot, { backgroundColor: connected ? "#16a34a" : "#ef4444" }]} />
                        <Text style={styles.liveText}>{connected ? "Live" : "Offline"}</Text>
                    </View>
                </View>

                <View style={styles.road}>
                    {[0, 1, 2, 3, 4, 5].map((i) => <View key={"a" + i} style={[styles.dash, { left: "33%", top: 10 + i * 40 }]} />)}
                    {[0, 1, 2, 3, 4, 5].map((i) => <View key={"b" + i} style={[styles.dash, { left: "66%", top: 10 + i * 40 }]} />)}

                    {s.head !== 0 && (
                        <View style={[styles.headTag, s.head < 0 ? { left: 16 } : { right: 16 }]}>
                            <Ionicons name={s.head < 0 ? "arrow-back" : "arrow-forward"} size={18} color="#fff" />
                            <Ionicons name="eye" size={22} color="#fff" style={{ marginHorizontal: 4 }} />
                            <Text style={styles.headText}>{s.head < 0 ? "LEFT" : "RIGHT"}</Text>
                        </View>
                    )}

                    <Animated.View style={{ transform: [{ translateX }, { rotate }] }}>
                        <MaterialCommunityIcons name="motorbike" size={64} color={s.color} />
                    </Animated.View>
                </View>

                <View style={[styles.card, { borderColor: s.color }]}>
                    <Ionicons name={s.icon} size={44} color={s.color} />
                    <View style={{ marginLeft: 14, flex: 1 }}>
                        <Text style={[styles.status, { color: s.color }]}>{s.label}</Text>
                        <Text style={styles.sub}>{s.sub}</Text>
                    </View>
                </View>

                <Text style={styles.section}>Recent events</Text>
                {history.length === 0 ? (
                    <Text style={styles.empty}>{connected ? "Waiting for helmet data…" : "Connecting to Firebase…"}</Text>
                ) : (
                    history.map((e) => (
                        <View key={e.key} style={styles.row}>
                            <View style={[styles.dotSm, { backgroundColor: STATES[e.status].color }]} />
                            <Text style={styles.rowText}>{STATES[e.status].label}</Text>
                            <Text style={styles.rowTime}>{e.time.toLocaleTimeString()}</Text>
                        </View>
                    ))
                )}
            </ScrollView>

            <BottomNav active="lane" />
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#f3f4f6" },
    content: { padding: 16, paddingBottom: 110 },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
    title: { color: "#111827", fontSize: 22, fontWeight: "800" },
    live: { flexDirection: "row", alignItems: "center" },
    liveText: { color: "#6b7280", fontSize: 12, marginLeft: 6 },
    dot: { width: 10, height: 10, borderRadius: 5 },
    road: { height: 260, backgroundColor: "#1f2937", borderRadius: 16, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    dash: { position: "absolute", width: 4, height: 24, backgroundColor: "#4b5563", borderRadius: 2 },
    headTag: { position: "absolute", top: 16, flexDirection: "row", alignItems: "center", backgroundColor: "#2563eb", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20 },
    headText: { color: "#fff", fontWeight: "800", fontSize: 12 },
    card: { flexDirection: "row", alignItems: "center", borderWidth: 2, borderRadius: 16, padding: 16, marginTop: 16, backgroundColor: "#fff" },
    status: { fontSize: 26, fontWeight: "800" },
    sub: { color: "#6b7280", marginTop: 2 },
    section: { color: "#111827", fontSize: 16, fontWeight: "700", marginTop: 20, marginBottom: 8 },
    empty: { color: "#9ca3af" },
    row: { flexDirection: "row", alignItems: "center", paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#d1d5db" },
    dotSm: { width: 10, height: 10, borderRadius: 5, marginRight: 10 },
    rowText: { color: "#1f2937", flex: 1 },
    rowTime: { color: "#9ca3af", fontSize: 12 },
});