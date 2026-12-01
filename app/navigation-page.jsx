import React, { useState, useEffect, useRef, useMemo } from "react";

import {

  View,

  Text,

  StyleSheet,

  TouchableOpacity,

  TextInput,

  Modal,

  Animated,

  ScrollView,

  Keyboard,

  ActivityIndicator,
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";

import { useRouter } from "expo-router";

import * as Location from "expo-location";

import MapView, { Marker, Polyline } from "react-native-maps";

import { calculateRoute } from "../services/routeService";

import { extractRouteInstructions } from "../utils/routeInstructions.mjs";

import { buildManeuverPositions, getUpcomingTurn, } from "../utils/upcomingTurn.mjs";

import { stabilizeRouteProgress } from "../utils/routeProgressStabilizer.mjs";

import { calculateRouteProgress } from "../utils/routeProgress.mjs";

import { evaluateGpsReliability } from "../utils/gpsReliability.mjs";

import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import BottomNav from "../components/BottomNav";
import AsyncStorage from "@react-native-async-storage/async-storage";
// Voice navigation from the MotoSafe server (the same one the helmet and the voice assistant use)
import { onNavState, startNavigation, stopNavigation, beginStreaming, isNavigating } from "../voice/navVoice";
import { getServer, HELMET_DEVICE_ID } from "../voice/voiceApi";

// ─────────────────────────────────────────────────────────────

// Mic Pulse Animation

// ─────────────────────────────────────────────────────────────

function MicPulse() {

  const s1 = useRef(new Animated.Value(1)).current;

  const s2 = useRef(new Animated.Value(1)).current;

  useEffect(() => {

    const pulse = (val, delay) =>

      Animated.loop(

        Animated.sequence([

          Animated.delay(delay),

          Animated.timing(val, {

            toValue: 1.6,

            duration: 800,

            useNativeDriver: true,

          }),

          Animated.timing(val, {

            toValue: 1,

            duration: 800,

            useNativeDriver: true,

          }),

        ]),

      ).start();

    pulse(s1, 0);

    pulse(s2, 400);

  }, []);

  return (

    <View style={mic.wrapper}>

      <Animated.View

        style={[

          mic.ring,

          {

            transform: [{ scale: s2 }],

            opacity: 0.15,

          },

        ]}

      />

      <Animated.View

        style={[

          mic.ring,

          {

            transform: [{ scale: s1 }],

            opacity: 0.25,

          },

        ]}

      />

      <View style={mic.circle}>

        <Feather name="mic" size={44} color="#fff" />

      </View>

    </View>

  );

}

const mic = StyleSheet.create({

  wrapper: {

    alignItems: "center",

    justifyContent: "center",

    marginBottom: 32,

  },

  ring: {

    position: "absolute",

    width: 120,

    height: 120,

    borderRadius: 60,

    backgroundColor: "#2563eb",

  },

  circle: {

    width: 90,

    height: 90,

    borderRadius: 45,

    backgroundColor: "#2563eb",

    justifyContent: "center",

    alignItems: "center",

  },

});

// ─────────────────────────────────────────────────────────────

// Real Map Background

// ─────────────────────────────────────────────────────────────

function MapBackground({
  currentLocation,
  mapRef,
  selectedDestination,
  onDestinationSelect,
  routeData,
  serverRoute,
}) {

  if (!currentLocation) {

    return (

      <View

        style={[

          StyleSheet.absoluteFill,

          {

            backgroundColor: "#e8f0fe",

            justifyContent: "center",

            alignItems: "center",

          },

        ]}

      >

        <Text style={{ color: "#64748b", fontWeight: "600" }}>

          Getting your location...

        </Text>

      </View>

    );

  }

  const { latitude, longitude } = currentLocation.coords;

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      initialRegion={{
        latitude,
        longitude,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      }}
      showsUserLocation
      showsMyLocationButton={false}
      onLongPress={(event) => {
        onDestinationSelect(event.nativeEvent.coordinate);
      }}
    >
      {selectedDestination && (
        <Marker
          coordinate={selectedDestination}
          title="Selected Destination"
          description="MotoSafe destination"
          pinColor="#2563eb"
        />
      )}
      {routeData?.coordinates?.length > 1 && (
        <Polyline
          coordinates={routeData.coordinates}
          strokeColor="#2563eb"
          strokeWidth={5}
        />
      )}
      {serverRoute?.points?.length > 1 && (
        <Polyline
          coordinates={serverRoute.points.map(([lat, lon]) => ({ latitude: lat, longitude: lon }))}
          strokeColor="#2563eb"
          strokeWidth={6}
        />
      )}
      {serverRoute?.points?.length > 1 && (
        <Marker
          coordinate={{
            latitude: serverRoute.points[serverRoute.points.length - 1][0],
            longitude: serverRoute.points[serverRoute.points.length - 1][1],
          }}
          title="Destination"
          pinColor="#ef4444"
        />
      )}
    </MapView>
  );
}
// ─────────────────────────────────────────────────────────────

// MotoSafe server helpers (voice navigation)

// ─────────────────────────────────────────────────────────────

async function navApi(path, { method = "GET", body } = {}) {
  const { url, code } = await getServer();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(url + path, {
      method,
      signal: ctl.signal,
      body: body ? JSON.stringify(body) : undefined,
      headers: {
        ...(body ? { "content-type": "application/json" } : {}),
        ...(code ? { "x-access-code": code } : {}),
      },
    });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// say the next direction again (in the helmet, or on the phone if the helmet is off)
async function repeatDirection(text) {
  if (!text) return;
  try {
    await navApi("/api/helmet/say", {
      method: "POST",
      body: { deviceId: HELMET_DEVICE_ID, text, urgent: true },
    });
  } catch (_) {}
}

const turnIcon = (kind = "", text = "") => {
  const k = `${kind} ${text}`.toLowerCase();
  if (/arriv/.test(k)) return "flag";
  if (/uturn|u-turn/.test(k)) return "rotate-ccw";
  if (/roundabout/.test(k)) return "refresh-cw";
  if (/left/.test(k)) return "corner-up-left";
  if (/right/.test(k)) return "corner-up-right";
  return "arrow-up";
};

const QUICK_PLACES = ["LUMS", "FAST NUCES", "Mall Road", "Liberty Market", "Emporium Mall"];
const MAP_MODE_KEY = "motosafe_map_mode";

// ─────────────────────────────────────────────────────────────

// Simple Map (no Google key needed): draws the route, you and the destination

// ─────────────────────────────────────────────────────────────

function RouteSketch({ points, rider, zoom = 1, topInset = 190, bottomInset = 300 }) {
  const [size, setSize] = useState(null);
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1600, useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const view = useMemo(() => {
    if (!size) return null;
    const route = Array.isArray(points) ? points.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])) : [];
    const all = route.length ? [...route] : [];
    if (rider) all.push([rider.lat, rider.lon]);
    if (!all.length) return null;

    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (const [la, lo] of all) {
      minLat = Math.min(minLat, la); maxLat = Math.max(maxLat, la);
      minLon = Math.min(minLon, lo); maxLon = Math.max(maxLon, lo);
    }
    const kx = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const spanX = Math.max((maxLon - minLon) * kx, 0.006);
    const spanY = Math.max(maxLat - minLat, 0.006);
    const availW = size.w - 60;
    const availH = Math.max(size.h - topInset - bottomInset, 120);
    const scale = Math.min(availW / spanX, availH / spanY) * zoom;

    // zoomed in → keep the rider in the middle; otherwise show the whole route
    const follow = zoom > 1 && rider;
    const cLat = follow ? rider.lat : (minLat + maxLat) / 2;
    const cLon = follow ? rider.lon : (minLon + maxLon) / 2;
    const cy = topInset + availH / 2;
    const project = ([la, lo]) => ({
      x: size.w / 2 + (lo - cLon) * kx * scale,
      y: cy - (la - cLat) * scale,
    });

    // at most ~220 line pieces, so it stays smooth on any phone
    const step = Math.max(1, Math.ceil(route.length / 220));
    const pts = route.filter((_, i) => i % step === 0 || i === route.length - 1).map(project);
    const segs = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const off = (v, max) => v < -50 || v > max + 50;
      if ((off(a.x, size.w) && off(b.x, size.w)) || (off(a.y, size.h) && off(b.y, size.h))) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.5) continue;
      segs.push({ a, b, len, angle: Math.atan2(b.y - a.y, b.x - a.x) });
    }
    return {
      segs,
      start: pts.length ? pts[0] : null,
      end: pts.length ? pts[pts.length - 1] : null,
      me: rider ? project([rider.lat, rider.lon]) : null,
      metresPerPx: 111195 / scale,
    };
  }, [size, points, rider, zoom, topInset, bottomInset]);

  const TH = 6;
  const ring = {
    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
  };

  // a scale bar (100 m / 500 m / 1 km …)
  let scaleBar = null;
  if (view?.metresPerPx) {
    const nice = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
    const metres = nice.find((m) => m / view.metresPerPx >= 60) || 10000;
    scaleBar = { px: metres / view.metresPerPx, label: metres >= 1000 ? `${metres / 1000} km` : `${metres} m` };
  }

  return (
    <View
      style={[StyleSheet.absoluteFill, sketch.bg]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      pointerEvents="none"
    >
      {/* light grid so it reads as a map */}
      {size &&
        Array.from({ length: Math.ceil(size.w / 48) }).map((_, i) => (
          <View key={`v${i}`} style={[sketch.gridV, { left: i * 48 }]} />
        ))}
      {size &&
        Array.from({ length: Math.ceil(size.h / 48) }).map((_, i) => (
          <View key={`h${i}`} style={[sketch.gridH, { top: i * 48 }]} />
        ))}

      {!view && (
        <View style={sketch.center}>
          <Text style={sketch.waitText}>Getting your location...</Text>
        </View>
      )}

      {view?.segs.map((s, i) => (
        <View
          key={i}
          style={{
            position: "absolute",
            left: (s.a.x + s.b.x) / 2 - (s.len + TH) / 2,
            top: (s.a.y + s.b.y) / 2 - TH / 2,
            width: s.len + TH,
            height: TH,
            borderRadius: TH / 2,
            backgroundColor: "#2563eb",
            transform: [{ rotate: `${s.angle}rad` }],
          }}
        />
      ))}

      {view?.start && view.segs.length > 0 && (
        <View style={[sketch.startDot, { left: view.start.x - 7, top: view.start.y - 7 }]} />
      )}

      {view?.end && view.segs.length > 0 && (
        <View style={[sketch.pin, { left: view.end.x - 16, top: view.end.y - 32 }]}>
          <Ionicons name="location" size={32} color="#ef4444" />
        </View>
      )}

      {view?.me && (
        <View style={[sketch.meWrap, { left: view.me.x - 22, top: view.me.y - 22 }]}>
          <Animated.View style={[sketch.meRing, ring]} />
          <View style={sketch.meDot} />
        </View>
      )}

      {scaleBar && (
        <View style={[sketch.scaleWrap, { bottom: bottomInset - 34 }]}>
          <View style={[sketch.scaleBar, { width: scaleBar.px }]} />
          <Text style={sketch.scaleText}>{scaleBar.label}  ·  Simple map</Text>
        </View>
      )}
    </View>
  );
}

const sketch = StyleSheet.create({
  bg: { backgroundColor: "#eef3fb", overflow: "hidden" },
  gridV: { position: "absolute", top: 0, bottom: 0, width: 1, backgroundColor: "rgba(37,99,235,0.06)" },
  gridH: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: "rgba(37,99,235,0.06)" },
  center: { ...StyleSheet.absoluteFillObject, justifyContent: "center", alignItems: "center" },
  waitText: { color: "#64748b", fontWeight: "600" },
  startDot: { position: "absolute", width: 14, height: 14, borderRadius: 7, backgroundColor: "#16a34a", borderWidth: 3, borderColor: "#fff" },
  pin: { position: "absolute", width: 32, height: 32, alignItems: "center" },
  meWrap: { position: "absolute", width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  meRing: { position: "absolute", width: 22, height: 22, borderRadius: 11, backgroundColor: "#2563eb" },
  meDot: { width: 18, height: 18, borderRadius: 9, backgroundColor: "#2563eb", borderWidth: 3, borderColor: "#fff", elevation: 4 },
  scaleWrap: { position: "absolute", left: 16 },
  scaleBar: { height: 4, borderRadius: 2, backgroundColor: "#475569", marginBottom: 3 },
  scaleText: { fontSize: 10, color: "#475569", fontWeight: "600" },
});

// ─────────────────────────────────────────────────────────────

// Main Component

// ─────────────────────────────────────────────────────────────

const formatGpsSpeed = (speedMetersPerSecond) => {
  if (
    typeof speedMetersPerSecond !== "number" ||
    !Number.isFinite(speedMetersPerSecond) ||
    speedMetersPerSecond < 0
  ) {
    return "--";
  }

  const speedKmh = speedMetersPerSecond * 3.6;

  // Suppress very small GPS speed readings.
  if (speedKmh < 2) {
    return "0";
  }

  return Math.round(speedKmh).toString();
};

const formatDistance = (meters) => {
  if (!Number.isFinite(meters)) return "--";

  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }

  return `${(meters / 1000).toFixed(1)} km`;
};

const formatDuration = (seconds) => {
  if (!Number.isFinite(seconds)) return "--";

  const minutes = Math.ceil(seconds / 60);

  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  return `${hours} hr ${remainingMinutes} min`;
};

const formatArrivalTime = (seconds) => {
  if (!Number.isFinite(seconds)) return "--";

  const arrival = new Date(Date.now() + seconds * 1000);

  return arrival.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
};

export default function NavigationPage() {

  const router = useRouter();

  const mapRef = useRef(null);

  const [voiceOpen, setVoiceOpen] = useState(false);

  const [destination, setDestination] = useState("");

  const [navigationStatus, setNavigationStatus] = useState("idle");

  const [routeData, setRouteData] = useState(null);

  const [selectedDestination, setSelectedDestination] = useState(null);

  const [routeLoading, setRouteLoading] = useState(false);

  const [routeError, setRouteError] = useState("");

  const [currentLocation, setCurrentLocation] = useState(null);

  const [gpsCheckTime, setGpsCheckTime] = useState(() => Date.now());

  const previousGpsDebugRef = useRef(null);

  const [stableRouteProgress, setStableRouteProgress] = useState(null);

  const [progressStatus, setProgressStatus] = useState("waiting");

  const previousProgressRef = useRef(null);

  // Check GPS freshness every two seconds during navigation.
  useEffect(() => {
    if (navigationStatus !== "navigating") {
      return;
    }

    setGpsCheckTime(Date.now());

    const timer = setInterval(() => {
      setGpsCheckTime(Date.now());
    }, 2000);

    return () => clearInterval(timer);
  }, [navigationStatus]);

  // Evaluate freshness and reported location accuracy.
  const gpsReliability = useMemo(() => {
    return evaluateGpsReliability(currentLocation, {
      now: gpsCheckTime,
      maxAgeMs: 10000,
      maxAccuracyMeters: 35,
    });
  }, [currentLocation, gpsCheckTime]);

  const routeProgress = useMemo(() => {
    if (
      navigationStatus !== "navigating" ||
      !routeData ||
      !currentLocation?.coords ||
      !gpsReliability.reliable
    ) {
      return null;
    }

    const {
      latitude,
      longitude,
      accuracy,
    } = currentLocation.coords;

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude)
    ) {
      return null;
    }

    // Reject GPS fixes with poor reported accuracy.
    if (
      !Number.isFinite(accuracy) ||
      accuracy > 35
    ) {
      return null;
    }

    const progress = calculateRouteProgress(
      { latitude, longitude },
      routeData.coordinates,
      routeData.distanceMeters
    );

    // Do not trust progress if the rider is far from the route.
    if (
      !progress ||
      progress.distanceFromRouteMeters > 35
    ) {
      return null;
    }

    return progress;
  }, [navigationStatus, routeData, currentLocation, gpsReliability.reliable,]);

  useEffect(() => {
    if (navigationStatus !== "navigating" || !routeData) {
      return;
    }

    // Do not display live progress from an unreliable GPS fix.
    if (!routeProgress) {
      setStableRouteProgress(null);

      setProgressStatus(
        gpsReliability.status === "stale"
          ? "gps-stale"
          : gpsReliability.status === "poor-accuracy"
            ? "gps-inaccurate"
            : "gps-unavailable"
      );

      return;
    }

    const timestamp = currentLocation?.timestamp;

    if (!Number.isFinite(timestamp)) {
      setStableRouteProgress(null);
      setProgressStatus("gps-unavailable");
      return;
    }

    const current = {
      ...routeProgress,
      timestamp,
    };

    const result = stabilizeRouteProgress(
      previousProgressRef.current,
      current
    );

    setProgressStatus(result.status);

    if (
      result.status === "accepted" ||
      result.status === "held"
    ) {
      previousProgressRef.current = result.progress;
      setStableRouteProgress(result.progress);
    } else {
      // Keep the last valid progress internally, but don't
      // display potentially inaccurate data.
      setStableRouteProgress(null);
    }
  }, [
    navigationStatus,
    routeData,
    routeProgress,
    currentLocation,
    gpsReliability.status,
  ]);

  // Prepare real maneuver positions from OSRM route steps.
  const routeManeuvers = useMemo(() => {
    if (!routeData?.steps || !routeData?.instructions) {
      return [];
    }

    return buildManeuverPositions(
      routeData.steps,
      routeData.instructions
    );
  }, [routeData]);

  // Identify the next maneuver using stabilized GPS progress.
  const upcomingTurn = useMemo(() => {
    if (
      navigationStatus !== "navigating" ||
      !stableRouteProgress ||
      routeManeuvers.length === 0 ||
      !routeData?.distanceMeters
    ) {
      return null;
    }

    return getUpcomingTurn(
      routeManeuvers,
      stableRouteProgress.progressFraction,
      routeData.distanceMeters
    );
  }, [
    navigationStatus,
    stableRouteProgress,
    routeManeuvers,
    routeData,
  ]);

  const [locationError, setLocationError] = useState(null);

  // ── Voice navigation from the MotoSafe server ──────────────
  // The server finds the place, plans the route and decides every direction (the same
  // navigation that "go to LUMS" starts from the helmet or the voice assistant).
  const [serverNav, setServerNav] = useState({ active: false });
  const [serverRoute, setServerRoute] = useState(null);
  const [serverStarting, setServerStarting] = useState(false);
  const [serverMessage, setServerMessage] = useState("");
  const startingRef = useRef(false);
  const serverActiveRef = useRef(false);
  const routeKeyRef = useRef("");

  // Map: the simple map works without any key. Google map is the fallback (tap the layers button).
  const [mapMode, setMapMode] = useState("simple");
  const [sketchZoom, setSketchZoom] = useState(1);

  useEffect(() => {
    AsyncStorage.getItem(MAP_MODE_KEY)
      .then((m) => m === "google" && setMapMode("google"))
      .catch(() => {});
  }, []);

  const toggleMapMode = () => {
    const next = mapMode === "google" ? "simple" : "google";
    setMapMode(next);
    AsyncStorage.setItem(MAP_MODE_KEY, next).catch(() => {});
  };

  // updates pushed by the app's GPS sender (about once a second while navigating)
  useEffect(() => onNavState((st) => {
    if (!st.active && startingRef.current) return;
    setServerNav(st);
  }), []);

  // ask the server too: the navigation may have been started from the helmet,
  // and while the simulator drives the phone may not be moving
  useEffect(() => {
    let alive = true;
    let timer = null;

    const tick = async () => {
      try {
        const st = await navApi(`/api/nav/state?deviceId=${encodeURIComponent(HELMET_DEVICE_ID)}`);
        if (alive && st && !startingRef.current) {
          if (st.active) {
            setServerNav((prev) => ({ ...st, phase: "navigating", kind: st.kind || prev.kind }));
            if (!isNavigating()) beginStreaming();      // keep sending this phone's GPS
          } else if (st.active === false) {
            setServerNav((prev) => (prev.phase === "routing" ? prev : { active: false }));
          }
        }
      } catch (_) {}
      if (alive) timer = setTimeout(tick, serverActiveRef.current ? 2000 : 4000);
    };

    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  const serverActive = !!serverNav.active;
  serverActiveRef.current = serverActive;

  // fetch the route line once per destination / reroute
  useEffect(() => {
    if (!serverActive) {
      routeKeyRef.current = "";
      setServerRoute(null);
      return;
    }
    if (serverNav.phase === "routing") return;

    const key = `${serverNav.destination}|${serverNav.routeVer || 0}`;
    if (routeKeyRef.current === key) return;
    routeKeyRef.current = key;

    navApi(`/api/nav/state?deviceId=${encodeURIComponent(HELMET_DEVICE_ID)}&route=1`)
      .then((st) => {
        if (st?.route?.points?.length > 1) {
          setServerRoute(st.route);
          if (mapRef.current) {
            mapRef.current.fitToCoordinates(
              st.route.points.map(([lat, lon]) => ({ latitude: lat, longitude: lon })),
              { edgePadding: { top: 200, right: 50, bottom: 300, left: 50 }, animated: true }
            );
          }
        }
      })
      .catch(() => {
        routeKeyRef.current = "";
      });
  }, [serverActive, serverNav.destination, serverNav.routeVer, serverNav.phase]);

  const handleServerGo = async (text) => {
    const query = String(text ?? destination).trim();
    if (!query || serverStarting) return;

    Keyboard.dismiss();
    setServerMessage("");
    setServerStarting(true);
    startingRef.current = true;

    // a manual (long-press) route is replaced by the voice navigation
    previousProgressRef.current = null;
    setStableRouteProgress(null);
    setSelectedDestination(null);
    setRouteData(null);
    setNavigationStatus("idle");
    setServerNav({ active: true, phase: "routing", destination: query, nextText: "" });

    const voiceLang = /[\u0600-\u06FF]/.test(query) ? "ur" : "en";
    const r = await startNavigation(query, { voiceLang });

    startingRef.current = false;
    setServerStarting(false);

    if (!r?.ok) {
      setServerNav({ active: false });
      setServerMessage(
        r?.error === "not-found"
          ? `Couldn't find "${query}". Try the full name.`
          : r?.error === "no-gps"
            ? "Waiting for your GPS location. Try again in a moment."
            : r?.error === "no-route"
              ? "No route found to that place."
              : r?.error || "Could not start navigation."
      );
    } else if (r.already) {
      setServerNav({ active: false });
      setServerMessage(`You are already at ${r.destination}.`);
    } else {
      setDestination(r.destination || query);
      // show the first direction straight away (don't wait for the next GPS fix)
      try {
        const st = await navApi(`/api/nav/state?deviceId=${encodeURIComponent(HELMET_DEVICE_ID)}`);
        if (st?.active) setServerNav({ ...st, phase: "navigating" });
      } catch (_) {}
    }
  };

  const handleServerStop = async () => {
    setServerNav({ active: false });
    setServerRoute(null);
    setDestination("");
    await stopNavigation();
  };

  // where to draw the rider: the server's last position (also follows the web simulator)
  const riderPos = useMemo(() => {
    if (serverActive && serverNav.pos && Number.isFinite(serverNav.pos.lat)) {
      return { lat: serverNav.pos.lat, lon: serverNav.pos.lon };
    }
    if (currentLocation?.coords) {
      return { lat: currentLocation.coords.latitude, lon: currentLocation.coords.longitude };
    }
    return null;
  }, [serverActive, serverNav.pos, currentLocation]);

  const sketchPoints = serverRoute?.points?.length > 1
    ? serverRoute.points
    : routeData?.coordinates?.length > 1
      ? routeData.coordinates.map((c) => [c.latitude, c.longitude])
      : null;

  const shownSpeed = serverNav.simulating && Number.isFinite(serverNav.pos?.speed)
    ? serverNav.pos.speed
    : currentLocation?.coords?.speed;

  useEffect(() => {

    let locationSubscription = null;

    let isMounted = true;

    const startLocationTracking = async () => {

      try {

        const { status } = await Location.requestForegroundPermissionsAsync();

        if (status !== "granted") {

          if (isMounted) {

            setLocationError("Location permission was denied.");

          }

          return;

        }

        const initialLocation = await Location.getCurrentPositionAsync({

          accuracy: Location.Accuracy.High,

        });

        if (isMounted) {

          setCurrentLocation(initialLocation);

          setLocationError(null);

        }

        locationSubscription = await Location.watchPositionAsync(

          {

            accuracy: Location.Accuracy.High,

            timeInterval: 2000,

            distanceInterval: 5,

          },

          (location) => {
            if (isMounted) {
              const { speed, accuracy, latitude, longitude } =
                location.coords;

              const previous = previousGpsDebugRef.current;

              let displacementMeters = null;

              if (previous) {
                const latDelta = (latitude - previous.latitude) * 111195;

                const lonDelta =
                  (longitude - previous.longitude) *
                  111195 *
                  Math.cos((latitude * Math.PI) / 180);

                displacementMeters = Math.hypot(latDelta, lonDelta);
              }

              console.log("[MotoSafe GPS Diagnostic]", {
                speedKmh:
                  Number.isFinite(speed) && speed >= 0
                    ? Number((speed * 3.6).toFixed(1))
                    : null,

                accuracyMeters: Number.isFinite(accuracy)
                  ? Number(accuracy.toFixed(1))
                  : null,

                displacementMeters: Number.isFinite(displacementMeters)
                  ? Number(displacementMeters.toFixed(1))
                  : null,

                elapsedSeconds: previous
                  ? Number(
                    ((location.timestamp - previous.timestamp) / 1000)
                      .toFixed(1)
                  )
                  : null,
              });

              previousGpsDebugRef.current = {
                latitude,
                longitude,
                timestamp: location.timestamp,
              };

              setCurrentLocation(location);
              setLocationError(null);
            }
          },

        );

      } catch (error) {

        console.error("Location tracking error:", error);

        if (isMounted) {

          setLocationError("Unable to get current location.");

        }

      }

    };

    startLocationTracking();

    return () => {

      isMounted = false;

      if (locationSubscription) {

        locationSubscription.remove();

      }

    };

  }, []);

  const handleDestinationSelect = (coordinate) => {
    previousProgressRef.current = null;
    setStableRouteProgress(null);
    setProgressStatus("waiting");
    setSelectedDestination({
      latitude: coordinate.latitude,
      longitude: coordinate.longitude,
    });

    setDestination("Selected location");
    setRouteData(null);
    setNavigationStatus("idle");
  };

  const handleCalculateRoute = async () => {
    if (!currentLocation?.coords || !selectedDestination || routeLoading) {
      return;
    }

    setRouteLoading(true);
    setRouteError("");
    setRouteData(null);
    setNavigationStatus("idle");

    try {
      const origin = {
        latitude: currentLocation.coords.latitude,
        longitude: currentLocation.coords.longitude,
      };

      const route = await calculateRoute(
        origin,
        selectedDestination
      );

      const instructions = extractRouteInstructions(route.steps);

      console.log(
        "[MotoSafe Navigation] Route instructions:",
        instructions.map((item) => item.instruction)
      );

      setRouteData({
        ...route,
        instructions,
      });

      setNavigationStatus("preview");

      if (route.coordinates.length > 1) {
        mapRef.current?.fitToCoordinates(route.coordinates, {
          edgePadding: {
            top: 140,
            right: 50,
            bottom: 250,
            left: 50,
          },
          animated: true,
        });
      }
    } catch (error) {
      console.error("MotoSafe route calculation:", error);
      setRouteError(error.message || "Could not calculate route.");
    } finally {
      setRouteLoading(false);
    }
  };

  const handleStartNavigation = () => {
    if (!routeData || !selectedDestination) {
      return;
    }

    previousProgressRef.current = null;
    setStableRouteProgress(null);
    setProgressStatus("waiting");

    setNavigationStatus("navigating");
  };

  const handleEndNavigation = () => {
    previousProgressRef.current = null;
    setStableRouteProgress(null);
    setProgressStatus("waiting");

    setNavigationStatus("idle");
    setRouteData(null);
    setRouteError("");
  };

  const refreshLocation = async () => {

    try {

      const location = await Location.getCurrentPositionAsync({

        accuracy: Location.Accuracy.High,

      });

      setCurrentLocation(location);

      setLocationError(null);

      const { latitude, longitude } = location.coords;

      mapRef.current?.animateToRegion(

        {

          latitude,

          longitude,

          latitudeDelta: 0.01,

          longitudeDelta: 0.01,

        },

        500,

      );

      console.log("MotoSafe GPS:", latitude, longitude);

    } catch (error) {

      console.error("Location refresh error:", error);

      setLocationError("Unable to refresh current location.");

    }

  };

  const handleMapZoom = async (zoomIn) => {
    if (!mapRef.current) return;

    try {
      const camera = await mapRef.current.getCamera();

      if (!camera) return;

      const currentZoom = Number.isFinite(camera.zoom)
        ? camera.zoom
        : 15;

      const newZoom = Math.max(
        3,
        Math.min(20, currentZoom + (zoomIn ? 1 : -1))
      );

      mapRef.current.animateCamera(
        {
          zoom: newZoom,
        },
        { duration: 300 }
      );
    } catch (error) {
      console.error("MotoSafe map zoom error:", error);
    }
  };

  return (

    <SafeAreaView style={styles.container}>

      {mapMode === "google" ? (
        <MapBackground
          currentLocation={currentLocation}
          mapRef={mapRef}
          selectedDestination={selectedDestination}
          onDestinationSelect={handleDestinationSelect}
          routeData={routeData}
          serverRoute={serverRoute}
        />
      ) : (
        <RouteSketch
          points={sketchPoints}
          rider={riderPos}
          zoom={sketchZoom}
        />
      )}

      {/* Top Overlay */}

      <View style={styles.topOverlay}>

        {/* Search */}

        <View style={styles.searchBar}>

          <View style={styles.searchIconBox}>

            <Feather name="search" size={17} color="#2563eb" />

          </View>

          <TextInput

            placeholder="Where to?"

            placeholderTextColor="#9ca3af"

            value={destination}

            onChangeText={(text) => {
              setDestination(text);
              setSelectedDestination(null);
              setRouteData(null);
              setRouteError("");
              setNavigationStatus("idle");
            }}

            style={styles.searchInput}

            returnKeyType="go"

            onSubmitEditing={() => handleServerGo()}

          />

          {destination.trim().length > 0 &&
            destination !== "Selected location" &&
            !serverActive && (
              <TouchableOpacity
                style={styles.goButton}
                onPress={() => handleServerGo()}
                disabled={serverStarting}
                accessibilityLabel="Start navigation"
              >
                {serverStarting ? (
                  <ActivityIndicator size="small" color="#2563eb" />
                ) : (
                  <Feather name="arrow-right" size={18} color="#2563eb" />
                )}
              </TouchableOpacity>
            )}

          <TouchableOpacity

            style={[styles.voiceButton, voiceOpen && styles.voiceButtonActive]}

            onPress={() => router.push("/voice-assistant")}

            accessibilityLabel="Voice assistant"

          >

            <Feather name="mic" size={17} color="#fff" />

          </TouchableOpacity>

        </View>
        {/* Voice navigation: next direction from the server (tap to hear it again) */}
        {serverActive && (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.floatingDirectionBanner}
            onPress={() => repeatDirection(serverNav.nextText)}
            accessibilityLabel="Repeat direction"
          >
            <View style={styles.floatingDirectionIcon}>
              {serverNav.phase === "routing" ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Feather
                  name={turnIcon(serverNav.kind, serverNav.nextText)}
                  size={29}
                  color="#ffffff"
                />
              )}
            </View>

            <View style={{ flex: 1 }}>
              <Text style={styles.floatingDirectionLabel}>
                {serverNav.phase === "routing" ? "FINDING THE ROUTE" : "NEXT DIRECTION"}
              </Text>

              <Text style={styles.floatingDirectionText} numberOfLines={2}>
                {serverNav.phase === "routing"
                  ? serverNav.destination
                  : serverNav.nextText || "Follow the route"}
              </Text>

              {serverNav.phase !== "routing" && Number.isFinite(serverNav.distToTurnM) && (
                <Text style={styles.floatingDirectionDistance}>
                  {`In ${formatDistance(serverNav.distToTurnM)}`}
                </Text>
              )}
            </View>

            {serverNav.phase !== "routing" && (
              <Feather name="volume-2" size={20} color="#bbf7d0" />
            )}
          </TouchableOpacity>
        )}

        {/* Quick destinations + messages */}
        {!serverActive && navigationStatus === "idle" && !selectedDestination && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
            keyboardShouldPersistTaps="handled"
          >
            {QUICK_PLACES.map((place) => (
              <TouchableOpacity
                key={place}
                style={styles.chip}
                onPress={() => {
                  setDestination(place);
                  handleServerGo(place);
                }}
              >
                <Feather name="navigation" size={12} color="#2563eb" />
                <Text style={styles.chipText}>{place}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {serverMessage ? (
          <View style={styles.messageBox}>
            <Feather name="info" size={15} color="#b45309" />
            <Text style={styles.messageText}>{serverMessage}</Text>
          </View>
        ) : null}

        {/* Floating Upcoming Direction Banner */}
        {!serverActive && navigationStatus === "navigating" && upcomingTurn && (
          <View style={styles.floatingDirectionBanner}>
            <View style={styles.floatingDirectionIcon}>
              <Feather
                name={
                  upcomingTurn.instruction.toLowerCase().includes("left")
                    ? "corner-up-left"
                    : upcomingTurn.instruction.toLowerCase().includes("right")
                      ? "corner-up-right"
                      : "navigation"
                }
                size={29}
                color="#ffffff"
              />
            </View>

            <View style={{ flex: 1 }}>
              <Text style={styles.floatingDirectionLabel}>
                NEXT DIRECTION
              </Text>

              <Text
                style={styles.floatingDirectionText}
                numberOfLines={2}
              >
                {upcomingTurn.instruction}
              </Text>

              <Text style={styles.floatingDirectionDistance}>
                {`In ${formatDistance(upcomingTurn.distanceToTurnMeters)}`}
              </Text>
            </View>
          </View>
        )}
      </View>

      {/* Selected Destination Panel */}
      {!serverActive && selectedDestination && navigationStatus === "idle" && (
        <View style={styles.destinationPanel}>
          <View style={{ flex: 1 }}>
            <Text style={styles.destinationTitle}>
              Destination Selected
            </Text>

            <Text style={styles.destinationCoordinates}>
              {selectedDestination.latitude.toFixed(5)},{" "}
              {selectedDestination.longitude.toFixed(5)}
            </Text>

            <Text style={styles.destinationHint}>
              Route calculation will be available after API integration.
            </Text>
            <TouchableOpacity
              onPress={handleCalculateRoute}
              disabled={routeLoading}
              style={{
                backgroundColor: "#2563eb",
                paddingVertical: 11,
                paddingHorizontal: 14,
                borderRadius: 10,
                alignSelf: "flex-start",
                marginTop: 12,
                opacity: routeLoading ? 0.6 : 1,
              }}
            >
              <Text style={{ color: "#fff", fontWeight: "700" }}>
                {routeLoading ? "Calculating..." : "Calculate Route"}
              </Text>
            </TouchableOpacity>

            {routeError ? (
              <Text style={{ color: "#dc2626", marginTop: 8 }}>
                {routeError}
              </Text>
            ) : null}
          </View>

          <TouchableOpacity
            style={styles.clearDestinationButton}
            onPress={() => {
              setSelectedDestination(null);
              setDestination("");
              setRouteData(null);
              setNavigationStatus("idle");
            }}
          >
            <Feather name="x" size={20} color="#ef4444" />
          </TouchableOpacity>
        </View>
      )}

      {/* Controls */}

      <View style={styles.mapControls}>

        <TouchableOpacity
          style={styles.controlBtn}
          onPress={toggleMapMode}
          accessibilityLabel={mapMode === "google" ? "Use the simple map" : "Use Google map"}
        >
          <Feather
            name={mapMode === "google" ? "map" : "layers"}
            size={19}
            color={mapMode === "google" ? "#16a34a" : "#2563eb"}
          />
        </TouchableOpacity>

        <View style={styles.controlDivider} />

        <TouchableOpacity

          style={styles.controlBtn}

          onPress={() => {
            setSketchZoom(1);
            refreshLocation();
          }}

        >

          <MaterialCommunityIcons

            name="crosshairs-gps"

            size={20}

            color="#2563eb"

          />

        </TouchableOpacity>

        <View style={styles.controlDivider} />

        <TouchableOpacity
          style={styles.controlBtn}
          onPress={() =>
            mapMode === "google"
              ? handleMapZoom(true)
              : setSketchZoom((z) => Math.min(16, z * 2))
          }
          accessibilityLabel="Zoom in"
        >
          <Feather name="plus" size={20} color="#374151" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.controlBtn}
          onPress={() =>
            mapMode === "google"
              ? handleMapZoom(false)
              : setSketchZoom((z) => Math.max(1, z / 2))
          }
          accessibilityLabel="Zoom out"
        >
          <Feather name="minus" size={20} color="#374151" />
        </TouchableOpacity>

      </View>


      {/* Route Preview / Navigation Panel */}
      {!serverActive &&
        routeData &&
        (navigationStatus === "preview" ||
          navigationStatus === "navigating") && (
          <View style={styles.bottomPanel}>

            <Text
              style={{
                fontSize: 17,
                fontWeight: "700",
                color: "#111827",
                marginBottom: 12,
              }}
            >
              {navigationStatus === "preview"
                ? "Route Preview"
                : "Navigation Started"}
            </Text>
            {/* Live GPS Speed */}
            {/* Floating GPS Speedometer */}
            {navigationStatus === "navigating" && (
              <View
                style={styles.floatingSpeedometer}
                pointerEvents="none"
              >
                <Text style={styles.speedometerValue}>
                  {formatGpsSpeed(currentLocation?.coords?.speed)}
                </Text>

                <Text style={styles.speedometerUnit}>
                  km/h
                </Text>
              </View>
            )}

            {/* GPS Route Progress Status */}
            {navigationStatus === "navigating" &&
              progressStatus !== "accepted" && (
                <Text
                  style={{
                    textAlign: "center",
                    color: "#64748b",
                    fontSize: 11,
                    marginBottom: 8,
                  }}
                >
                  {progressStatus === "gps-stale"
                    ? "GPS signal delayed — waiting for a fresh location"
                    : progressStatus === "gps-inaccurate"
                      ? "GPS accuracy is insufficient"
                      : progressStatus === "held"
                        ? "GPS fluctuation filtered"
                        : progressStatus === "gps-unavailable"
                          ? "Waiting for reliable GPS"
                          : progressStatus === "needs-recheck"
                            ? "Route position needs verification"
                            : progressStatus === "stale"
                              ? "Waiting for a fresh GPS update"
                              : "Waiting for route progress"}
                </Text>
              )}

            <View style={styles.statsRow}>

              <View style={styles.statItem}>
                <Feather name="map-pin" size={17} color="#2563eb" />

                <Text style={styles.statValue}>
                  {navigationStatus === "navigating"
                    ? stableRouteProgress
                      ? formatDistance(stableRouteProgress.remainingMeters)
                      : "--"
                    : formatDistance(routeData.distanceMeters)}
                </Text>

                <Text style={styles.statUnit}>
                  {navigationStatus === "navigating"
                    ? "Distance left"
                    : "Total distance"}
                </Text>
              </View>

              <View style={styles.statDivider} />

              <View style={styles.statItem}>
                <Feather name="clock" size={17} color="#2563eb" />

                <Text style={styles.statValue}>
                  {formatDuration(routeData.durationSeconds)}
                </Text>

                <Text style={styles.statUnit}>
                  Estimated duration
                </Text>
              </View>

              <View style={styles.statDivider} />

              <View style={styles.statItem}>
                <Ionicons name="navigate" size={17} color="#2563eb" />

                <Text style={styles.statValue}>
                  {formatArrivalTime(routeData.durationSeconds)}
                </Text>

                <Text style={styles.statUnit}>
                  Estimated arrival
                </Text>
              </View>

            </View>

            {navigationStatus === "preview" ? (
              <TouchableOpacity
                style={[
                  styles.endButton,
                  { backgroundColor: "#2563eb" },
                ]}
                onPress={handleStartNavigation}
              >
                <Feather name="navigation" size={17} color="#fff" />

                <Text style={[styles.endText, { color: "#fff" }]}>
                  Start Navigation
                </Text>
              </TouchableOpacity>
            ) : (
              <>

                <TouchableOpacity
                  style={styles.endButton}
                  onPress={handleEndNavigation}
                >
                  <Feather name="square" size={17} color="#ef4444" />

                  <Text style={styles.endText}>
                    End Navigation
                  </Text>
                </TouchableOpacity>
              </>
            )}

          </View>
        )}

      {/* Voice navigation panel (from the server) */}
      {serverActive && (
        <View style={styles.bottomPanel}>
          <Text style={styles.serverTitle} numberOfLines={1}>
            {serverNav.phase === "routing"
              ? "Finding the route..."
              : `To ${serverNav.destination}`}
          </Text>

          {serverNav.phase !== "routing" && (
            <View style={styles.floatingSpeedometer} pointerEvents="none">
              <Text style={styles.speedometerValue}>
                {formatGpsSpeed(shownSpeed)}
              </Text>
              <Text style={styles.speedometerUnit}>km/h</Text>
            </View>
          )}

          <Text style={styles.serverHint}>
            {serverNav.simulating
              ? "The web simulator is driving"
              : "Directions play in the helmet (on the phone if the helmet is off)"}
          </Text>

          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Feather name="map-pin" size={17} color="#2563eb" />
              <Text style={styles.statValue}>
                {formatDistance(serverNav.remainingM)}
              </Text>
              <Text style={styles.statUnit}>Distance left</Text>
            </View>

            <View style={styles.statDivider} />

            <View style={styles.statItem}>
              <Feather name="clock" size={17} color="#2563eb" />
              <Text style={styles.statValue}>
                {formatDuration(serverNav.remainingS)}
              </Text>
              <Text style={styles.statUnit}>Time left</Text>
            </View>

            <View style={styles.statDivider} />

            <View style={styles.statItem}>
              <Ionicons name="navigate" size={17} color="#2563eb" />
              <Text style={styles.statValue}>
                {serverNav.arrival || formatArrivalTime(serverNav.remainingS)}
              </Text>
              <Text style={styles.statUnit}>Arrival</Text>
            </View>
          </View>

          <TouchableOpacity style={styles.endButton} onPress={handleServerStop}>
            <Feather name="square" size={17} color="#fff" />
            <Text style={styles.endText}>End Navigation</Text>
          </TouchableOpacity>
        </View>
      )}

      <BottomNav active="navigation" />

      {/* Voice Modal */}

      <Modal visible={voiceOpen} transparent animationType="fade">

        <View style={styles.voiceOverlay}>

          <MicPulse />

          <Text style={styles.voiceTitle}>Listening...</Text>

          <Text style={styles.voiceSubtitle}>

            Say your destination or command

          </Text>

          <TouchableOpacity

            style={styles.cancelButton}

            onPress={() => setVoiceOpen(false)}

          >

            <Feather name="square" size={14} color="#fff" />

            <Text style={styles.cancelText}>Cancel</Text>

          </TouchableOpacity>

        </View>

      </Modal>

    </SafeAreaView>

  );

}

// ─────────────────────────────────────────────────────────────

// Styles

// ─────────────────────────────────────────────────────────────

const styles = StyleSheet.create({

  container: {

    flex: 1,

    backgroundColor: "#e8f0fe",

  },

  topOverlay: {

    padding: 16,

    paddingTop: 12,

    gap: 12,

    zIndex: 10,

  },
  floatingDirectionBanner: {
    backgroundColor: "#166534",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 8,
  },

  floatingDirectionIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },

  floatingDirectionLabel: {
    color: "#bbf7d0",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    marginBottom: 4,
  },

  floatingDirectionText: {
    color: "#ffffff",
    fontSize: 17,
    fontWeight: "800",
    lineHeight: 23,
  },

  floatingDirectionDistance: {
    color: "#dcfce7",
    fontSize: 15,
    fontWeight: "700",
    marginTop: 5,
  },
  searchBar: {

    backgroundColor: "rgba(255,255,255,0.98)",

    borderRadius: 20,

    paddingHorizontal: 14,

    paddingVertical: 11,

    flexDirection: "row",

    alignItems: "center",

    gap: 10,

    borderWidth: 1,

    borderColor: "rgba(37,99,235,0.08)",

    shadowColor: "#2563eb",

    shadowOffset: {

      width: 0,

      height: 4,

    },

    shadowOpacity: 0.08,

    shadowRadius: 12,

    elevation: 5,

  },

  searchIconBox: {

    width: 32,

    height: 32,

    borderRadius: 9,

    backgroundColor: "#eff6ff",

    justifyContent: "center",

    alignItems: "center",

  },

  searchInput: {

    flex: 1,

    fontSize: 15,

    fontWeight: "600",

    color: "#111827",

  },

  voiceButton: {

    backgroundColor: "#2563eb",

    padding: 9,

    borderRadius: 11,

  },

  voiceButtonActive: {

    backgroundColor: "#ef4444",

  },

  turnCard: {

    backgroundColor: "#fff",

    borderRadius: 18,

    padding: 16,

    flexDirection: "row",

    alignItems: "center",

    gap: 14,

    shadowColor: "#000",

    shadowOffset: {

      width: 0,

      height: 3,

    },

    shadowOpacity: 0.05,

    shadowRadius: 8,

    elevation: 4,

  },

  turnIconBox: {

    width: 52,

    height: 52,

    borderRadius: 14,

    backgroundColor: "#2563eb",

    justifyContent: "center",

    alignItems: "center",

  },

  turnDistance: {

    color: "#6b7280",

    fontSize: 12,

    fontWeight: "600",

    marginBottom: 3,

  },

  turnInstruction: {

    fontSize: 17,

    fontWeight: "800",

    color: "#0f172a",

  },

  turnNextBox: {

    alignItems: "center",

    gap: 2,

  },

  turnNextLabel: {

    fontSize: 10,

    color: "#9ca3af",

  },

  mapControls: {

    position: "absolute",

    right: 16,

    top: 230,

    backgroundColor: "#fff",

    borderRadius: 16,

    overflow: "hidden",

  },

  controlBtn: {

    width: 46,

    height: 46,

    justifyContent: "center",

    alignItems: "center",

  },

  controlDivider: {

    height: 1,

    backgroundColor: "#f1f5f9",

    marginHorizontal: 10,

  },
  floatingSpeedometer: {
    position: "absolute",
    right: 0,
    bottom: 180,
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: "#ffffff",
    borderWidth: 3,
    borderColor: "#1f2937",
    justifyContent: "center",
    alignItems: "center",
    elevation: 8,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    zIndex: 8,
  },

  speedometerValue: {
    color: "#111827",
    fontSize: 26,
    fontWeight: "800",
    lineHeight: 30,
  },

  speedometerUnit: {
    color: "#475569",
    fontSize: 11,
    fontWeight: "700",
  },

  bottomPanel: {

    position: "absolute",

    bottom: 110,

    left: 16,

    right: 16,

    gap: 6,

  },

  statsRow: {

    flexDirection: "row",

    backgroundColor: "#fff",

    borderRadius: 20,

    paddingVertical: 14,

  },

  statItem: {

    flex: 1,

    alignItems: "center",

    gap: 4,

  },

  statIconBox: {

    width: 28,

    height: 28,

    borderRadius: 8,

    backgroundColor: "#eff6ff",

    justifyContent: "center",

    alignItems: "center",

  },

  statValue: {

    fontSize: 20,

    fontWeight: "800",

    color: "#0f172a",

  },

  statUnit: {

    fontSize: 11,

    color: "#9ca3af",

  },

  statDivider: {

    width: 1,

    backgroundColor: "#f1f5f9",

  },

  endButton: {

    flexDirection: "row",

    alignItems: "center",

    justifyContent: "center",

    gap: 10,

    backgroundColor: "#ef4444",

    borderRadius: 18,

    paddingVertical: 15,

    shadowColor: "#ef4444",

    shadowOffset: {

      width: 0,

      height: 4,

    },

    shadowOpacity: 0.25,

    shadowRadius: 8,

    elevation: 6,

  },

  endIconBox: {

    width: 30,

    height: 30,

    borderRadius: 9,

    backgroundColor: "rgba(255,255,255,0.18)",

    justifyContent: "center",

    alignItems: "center",

  },

  endText: {

    fontSize: 15,

    fontWeight: "800",

    color: "#fff",

  },

voiceOverlay: {

    flex: 1,

    backgroundColor: "rgba(10,15,40,0.93)",

    justifyContent: "center",

    alignItems: "center",

    padding: 28,

  },

  voiceTitle: {

    fontSize: 30,

    fontWeight: "800",

    color: "#fff",

    marginBottom: 8,

  },

  voiceSubtitle: {

    color: "rgba(255,255,255,0.55)",

    fontSize: 14,

    marginBottom: 36,

  },

  cancelButton: {

    flexDirection: "row",

    alignItems: "center",

    gap: 8,

    borderWidth: 1.5,

    borderColor: "rgba(255,255,255,0.2)",

    paddingHorizontal: 28,

    paddingVertical: 13,

    borderRadius: 14,

  },

  cancelText: {

    color: "#fff",

    fontSize: 15,

    fontWeight: "700",

  },

  destinationPanel: {
    position: "absolute",
    bottom: 105,
    left: 16,
    right: 16,
    backgroundColor: "#ffffff",
    borderRadius: 18,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    elevation: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
  },

  destinationTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#111827",
  },

  destinationCoordinates: {
    fontSize: 13,
    color: "#2563eb",
    marginTop: 5,
  },

  destinationHint: {
    fontSize: 11,
    color: "#6b7280",
    marginTop: 6,
  },

  clearDestinationButton: {
    padding: 8,
    marginLeft: 10,
  },

  goButton: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#eff6ff",
    justifyContent: "center",
    alignItems: "center",
  },

  chipsRow: {
    gap: 8,
    paddingRight: 8,
  },

  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#ffffff",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(37,99,235,0.15)",
    elevation: 2,
  },

  chipText: {
    color: "#1e3a8a",
    fontSize: 13,
    fontWeight: "700",
  },

  messageBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#fffbeb",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: "#fde68a",
  },

  messageText: {
    flex: 1,
    color: "#92400e",
    fontSize: 13,
    fontWeight: "600",
  },

  serverTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#111827",
    backgroundColor: "rgba(255,255,255,0.92)",
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    overflow: "hidden",
    maxWidth: "75%",
  },

  serverHint: {
    fontSize: 11,
    color: "#475569",
    marginBottom: 2,
  },
});