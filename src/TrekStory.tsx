// Vertical story: globe intro, a camera following the trek over 3D satellite terrain,
// then a pull back to the whole route with totals.
import React, { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AbsoluteFill, Easing, interpolate, staticFile, useCurrentFrame, useDelayRender, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/CormorantGaramond";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import data from "./data.json";
import { fontFamily } from "./theme";

const serif = loadFont("normal", { weights: ["500"], subsets: ["latin", "vietnamese"] }).fontFamily;

type LL = [number, number]; // [lng, lat]

const km = (a: LL, b: LL) => {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b[1] - a[1]) * r) / 2) ** 2 +
    Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

// ---------- the track: [lat, lon, km, altitude, segment], lightly smoothed ----------
const trek = data.track.map((p, i) => {
  let h = 0;
  while (h < 3 && data.track[i - h - 1]?.[4] === p[4] && data.track[i + h + 1]?.[4] === p[4]) h++;
  const win = data.track.slice(i - h, i + h + 1);
  return [win.reduce((a, q) => a + q[1], 0) / win.length, win.reduce((a, q) => a + q[0], 0) / win.length] as LL;
});
const cum = [0];
for (let i = 1; i < trek.length; i++) cum.push(cum[i - 1] + km(trek[i - 1], trek[i]));
const total = cum[cum.length - 1];

/** Position at fraction u of the trek, plus the index of the last point passed. */
const along = (u: number): { at: LL; i: number } => {
  const d = Math.min(1, Math.max(0, u)) * total;
  let i = 0;
  while (i < trek.length - 2 && cum[i + 1] < d) i++;
  const a = trek[i];
  const b = trek[i + 1];
  const k = Math.min(1, Math.max(0, (d - cum[i]) / (cum[i + 1] - cum[i] || 1)));
  return { at: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], i };
};

const segEnd = [0, 1].map((seg) => data.track.filter((p) => p[4] <= seg).length - 1);
const share = (i: number) => cum[i] / total;
const START = trek[0];
const FINISH = trek[trek.length - 1];

// ---------- schedule ----------
const RELIEF = 1.9;
const FIRST = 4.5;
const HOPS = [
  { from: 0, to: share(segEnd[0]), move: 4.5, stop: 1, bearing: 132 },
  { from: share(segEnd[0]), to: share(segEnd[1]), move: 3.5, stop: 1.2, bearing: 145 },
  { from: share(segEnd[1]), to: 1, move: 5, stop: 1, bearing: 155 },
].map((h, i, all) => ({ ...h, t0: FIRST + all.slice(0, i).reduce((t, x) => t + x.move + x.stop, 0) }));
const lastHop = HOPS[HOPS.length - 1];
const END = lastHop.t0 + lastHop.move + lastHop.stop;
export const STORY_SECONDS = END + 6;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.inOut(Easing.cubic);
const hopAt = (t: number) => {
  const i = HOPS.findIndex((h) => t < h.t0 + h.move + h.stop);
  return i < 0 ? HOPS.length - 1 : i;
};
/** Fraction of the whole trek walked at time t. */
const walkedAt = (t: number) => {
  const h = HOPS[hopAt(t)];
  const u = interpolate(t, [h.t0, h.t0 + h.move], [0, 1], { ...clamp, easing: Easing.inOut(Easing.sin) });
  return h.from + (h.to - h.from) * u;
};

// ---------- camera: a pure function of time ----------
type Cam = { lng: number; lat: number; zoom: number; pitch: number; bearing: number; relief: number; elevation: number };
const lerp = (a: Cam, b: Cam, u: number) =>
  Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v + (b[k as keyof Cam] - v) * u])) as Cam;

/** An average around the walker, shrinking to nothing at both ends of the trail. */
const trailView = (u: number) => {
  const half = Math.min(0.9 / total, u, 1 - u);
  const at = Array.from({ length: 11 }, (_, i) => along(u + half * (i / 5 - 1)));
  return {
    lng: at.reduce((s, v) => s + v.at[0], 0) / at.length,
    lat: at.reduce((s, v) => s + v.at[1], 0) / at.length,
    altitude: at.reduce((s, v) => s + data.track[v.i][3], 0) / at.length,
  };
};

const follow = (t: number): Cam => {
  const i = hopAt(t);
  const h = HOPS[i];
  const from = HOPS[i - 1] ?? h;
  const turn = interpolate(t, [h.t0, h.t0 + h.move], [0, 1], { ...clamp, easing: ease });
  const v = trailView(walkedAt(t));
  return { lng: v.lng, lat: v.lat, zoom: 14, pitch: 64, bearing: from.bearing + (h.bearing - from.bearing) * turn, relief: RELIEF, elevation: v.altitude * RELIEF };
};

const lngs = trek.map((p) => p[0]);
const lats = trek.map((p) => p[1]);
const GLOBE: Cam = { lng: 106.8, lat: 12, zoom: 2.45, pitch: 0, bearing: 0, relief: 0, elevation: 0 };
const WHOLE: Cam = {
  lng: (Math.min(...lngs) + Math.max(...lngs)) / 2,
  lat: (Math.min(...lats) + Math.max(...lats)) / 2,
  zoom: Math.log2((360 * 1080 * 0.52) / (512 * (Math.max(...lngs) - Math.min(...lngs)))),
  pitch: 0, bearing: 0, relief: 0, elevation: 0,
};

const camera = (t: number): Cam => {
  if (t < FIRST) {
    const spin = { ...GLOBE, lng: interpolate(t, [0, 1.8], [78, GLOBE.lng], { ...clamp, easing: Easing.out(Easing.quad) }) };
    return lerp(spin, follow(FIRST), interpolate(t, [1.6, FIRST], [0, 1], { ...clamp, easing: ease }));
  }
  if (t > END) return lerp(follow(END), WHOLE, interpolate(t - END, [0, 2.4], [0, 1], { ...clamp, easing: ease }));
  return follow(t);
};

const TAGS = [
  { at: START, name: "Tà Năng", icon: "🚩", from: 3 },
  { at: trek[segEnd[0]], name: "Lunch break", icon: "🍙", from: HOPS[0].t0 + HOPS[0].move },
  { at: trek[segEnd[1]], name: "Camp", icon: "⛺", from: HOPS[1].t0 + HOPS[1].move },
  { at: FINISH, name: "Phan Dũng", icon: "🏁", from: lastHop.t0 + lastHop.move },
];

// ---------- map ----------
// the tile server drops requests under load, so retry instead of leaving holes in the picture
maplibregl.addProtocol("retry", async ({ url }, abort) => {
  const target = url.replace("retry://", "https://");
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(target, { signal: abort.signal });
      if (!res.ok) throw new Error(`${res.status} ${target}`);
      return { data: await res.arrayBuffer() };
    } catch (e) {
      if (abort.signal.aborted || attempt >= 6) throw e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt)); // eslint-disable-line @remotion/non-pure-animation
    }
  }
});

const style: maplibregl.StyleSpecification = {
  version: 8,
  projection: { type: "globe" },
  sources: {
    sat: { type: "raster", tiles: ["retry://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg"], tileSize: 256, maxzoom: 14 },
    dem: { type: "raster-dem", tiles: ["retry://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 12 },
    route: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
  },
  terrain: { source: "dem", exaggeration: RELIEF },
  sky: {
    "sky-color": "#7fb6ea",
    "horizon-color": "#dcebf8",
    "fog-color": "#c4d8ea",
    "fog-ground-blend": 0.8,
    "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 0.5, 8, 0],
  },
  layers: [
    { id: "sea", type: "background", paint: { "background-color": "#1d4a73" } },
    { id: "sat", type: "raster", source: "sat", paint: { "raster-fade-duration": 0, "raster-brightness-min": 0.1, "raster-saturation": 0.18, "raster-contrast": 0.08 } },
    { id: "route-case", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 10, "line-opacity": 0.55 } },
    { id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#1f7bff", "line-width": 6 } },
  ],
};

type Tag = { x: number; y: number; icon: string; name: string; scale: number };

export const TrekStory: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const box = useRef<HTMLDivElement>(null);
  const { delayRender, continueRender } = useDelayRender();
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [boot] = useState(() => delayRender("load map", { timeoutInMilliseconds: 180000 }));
  const [tags, setTags] = useState<Tag[]>([]);

  useEffect(() => {
    maplibregl.setWorkerUrl(staticFile("maplibre-gl-worker.mjs"));
    const m = new maplibregl.Map({
      container: box.current!,
      style,
      center: [GLOBE.lng, GLOBE.lat],
      zoom: GLOBE.zoom,
      maxPitch: 70,
      centerClampedToGround: false,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      pixelRatio: 1,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    m.once("load", () => {
      setMap(m);
      continueRender(boot);
    });
  }, [boot, continueRender]);

  useEffect(() => {
    if (!map) return;
    const handle = delayRender(`map frame ${frame}`, { timeoutInMilliseconds: 180000 });
    const c = camera(t);
    map.setTerrain({ source: "dem", exaggeration: Math.round(c.relief * 1000) / 1000 });
    map.jumpTo({ center: [c.lng, c.lat], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing, elevation: c.elevation });

    const u = t < FIRST ? 0 : walkedAt(t);
    const head = along(u);
    const coordinates = u > 0.001 ? [...trek.slice(0, head.i + 1), head.at] : [];
    (map.getSource("route") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: coordinates.length > 1 ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } }] : [],
    });

    map.once("idle", () => {
      const next = TAGS.filter((g) => t >= g.from)
        .map((g) => {
          const q = map.project(g.at);
          return { x: q.x, y: q.y, icon: g.icon, name: g.name, scale: interpolate(t - g.from, [0, 0.25, 0.4], [0.3, 1.12, 1], clamp) };
        })
        .filter((q) => q.x > 0 && q.x < width && q.y > 520 && q.y < height - 260);
      flushSync(() => setTags(next));
      requestAnimationFrame(() => continueRender(handle));
    });
    map.triggerRepaint();
  }, [map, frame]); // eslint-disable-line react-hooks/exhaustive-deps

  const walking = t >= FIRST && t < END;
  const { stats } = data;

  return (
    <AbsoluteFill style={{ backgroundColor: "#222224", fontFamily }}>
      <div ref={box} style={{ position: "absolute", width, height }} />
      {tags.map((g) => (
        <React.Fragment key={g.name}>
          <div style={{ position: "absolute", left: g.x - 11, top: g.y - 11, width: 14, height: 14, borderRadius: 20, background: "#1f7bff", border: "4px solid #fff", boxShadow: "0 0 10px #000" }} />
          <div style={{ position: "absolute", left: g.x, top: g.y - 26, transform: `translate(-50%,-100%) scale(${g.scale})`, whiteSpace: "nowrap", background: "rgba(10,14,24,.55)", borderRadius: 14, padding: "4px 16px", fontSize: 36, fontWeight: 600, color: "#fff" }}>
            {g.icon} {g.name}
          </div>
        </React.Fragment>
      ))}
      <div style={{ position: "absolute", top: 400, width, textAlign: "center", fontFamily: serif, fontSize: 82, color: "#fff", textShadow: "0 2px 14px rgba(0,0,0,.75)" }}>
        Tà Năng – Phan Dũng 🥾
      </div>
      {walking && (
        <div style={{ position: "absolute", bottom: 150, width, textAlign: "center", fontSize: 44, fontWeight: 600, color: "#fff", textShadow: "0 2px 12px #000, 0 0 4px #000" }}>
          {(walkedAt(t) * stats.km).toFixed(1)} km
        </div>
      )}
      {t > END + 1 && (
        <div style={{ position: "absolute", bottom: 130, width, display: "flex", justifyContent: "center", gap: 70, color: "#fff", textShadow: "0 2px 12px #000", opacity: interpolate(t - END, [1, 1.6], [0, 1], clamp) }}>
          {[[`${stats.km}`, "KM"], [stats.up.toLocaleString("en-US"), "M UP"], [stats.down.toLocaleString("en-US"), "M DOWN"]].map(([num, what]) => (
            <div key={what} style={{ textAlign: "center" }}>
              <div style={{ fontSize: 70, fontWeight: 800 }}>{num}</div>
              <div style={{ fontSize: 24, letterSpacing: 3, opacity: 0.8 }}>{what}</div>
            </div>
          ))}
        </div>
      )}
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 24, textAlign: "center", fontSize: 17, color: "rgba(255,255,255,.55)" }}>
        Sentinel-2 cloudless by EOX (Copernicus data 2020) · Terrain Tiles on AWS · MapLibre
      </div>
    </AbsoluteFill>
  );
};
