// rides/RouteMini.jsx — draws a saved ride's route (no map key needed): blue line, green start, red end,
// and a red ring where an accident happened.
import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet } from "react-native";

export default function RouteMini({ points = [], accidentAt = null, height = 190 }) {
  const [w, setW] = useState(0);
  const h = height, pad = 18, TH = 4;

  const view = useMemo(() => {
    const pts = (points || []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (!w || pts.length < 2) return null;
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const [la, lo] of pts) { a = Math.min(a, la); b = Math.max(b, la); c = Math.min(c, lo); d = Math.max(d, lo); }
    const kx = Math.cos((((a + b) / 2) * Math.PI) / 180);
    const sx = Math.max((d - c) * kx, 0.002), sy = Math.max(b - a, 0.002);
    const scale = Math.min((w - 2 * pad) / sx, (h - 2 * pad) / sy);
    const cLat = (a + b) / 2, cLon = (c + d) / 2;
    const P = ([la, lo]) => ({ x: w / 2 + (lo - cLon) * kx * scale, y: h / 2 - (la - cLat) * scale });
    const step = Math.max(1, Math.ceil(pts.length / 200));
    const xy = pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map(P);
    const segs = [];
    for (let i = 1; i < xy.length; i++) {
      const p = xy[i - 1], q = xy[i], len = Math.hypot(q.x - p.x, q.y - p.y);
      if (len > 0.5) segs.push({ p, q, len, ang: Math.atan2(q.y - p.y, q.x - p.x) });
    }
    const acc = accidentAt && Number.isFinite(accidentAt.lat) ? P([accidentAt.lat, accidentAt.lon]) : null;
    return { segs, start: xy[0], end: xy[xy.length - 1], acc };
  }, [w, points, accidentAt, h]);

  return (
    <View style={[styles.box, { height: h }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {!view && <Text style={styles.empty}>No route recorded for this ride</Text>}
      {view?.segs.map((s, i) => (
        <View
          key={i}
          style={{
            position: "absolute",
            left: (s.p.x + s.q.x) / 2 - (s.len + TH) / 2,
            top: (s.p.y + s.q.y) / 2 - TH / 2,
            width: s.len + TH,
            height: TH,
            borderRadius: TH / 2,
            backgroundColor: "#2563eb",
            transform: [{ rotate: `${s.ang}rad` }],
          }}
        />
      ))}
      {view && <View style={[styles.dot, { backgroundColor: "#16a34a", left: view.start.x - 6, top: view.start.y - 6 }]} />}
      {view && <View style={[styles.dot, { backgroundColor: "#ef4444", left: view.end.x - 6, top: view.end.y - 6 }]} />}
      {view?.acc && <View style={[styles.acc, { left: view.acc.x - 11, top: view.acc.y - 11 }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: "#eef3fb", borderRadius: 14, overflow: "hidden", justifyContent: "center" },
  empty: { textAlign: "center", color: "#6b7280", fontSize: 13 },
  dot: { position: "absolute", width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: "#fff" },
  acc: { position: "absolute", width: 22, height: 22, borderRadius: 11, borderWidth: 3, borderColor: "#dc2626" },
});
