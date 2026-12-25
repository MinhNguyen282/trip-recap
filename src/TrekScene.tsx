import React, { useEffect, useMemo, useState } from "react";
import { AbsoluteFill, Easing, interpolate, staticFile, useCurrentFrame, useDelayRender } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import data from "./data.json";
import { C, fontFamily, Panel, Stat } from "./theme";

export const TREK_FRAMES = 570;
const EXAG = 2.4;
const SEG_COLOR = [C.amber, C.orange, C.coral];
const SEG_NAME = ["Day 1 · Morning", "Day 1 · Afternoon", "Day 2 · Phan Dũng forest"];

// ---------- geography: 1 unit = 1 km, +x east, +z south ----------
const { tex, dem, stats } = data;
const track = data.track; // [lat, lon, km, altitude, segment]
const n = 256 * 2 ** tex.z;
const kmPerPx = (40075 * Math.cos((track[0][0] * Math.PI) / 180)) / n;
const WKM = tex.w * kmPerPx;
const HKM = tex.h * kmPerPx;

const heightAt = (u: number, v: number) => {
  const x = Math.min(dem.w - 1.001, Math.max(0, u * (dem.w - 1)));
  const y = Math.min(dem.h - 1.001, Math.max(0, v * (dem.h - 1)));
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [a, b] = [x - i, y - j];
  const h = (p: number, q: number) => dem.v[q * dem.w + p];
  return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
};

const place = (lat: number, lon: number, lift = 0.07) => {
  const u = (((lon + 180) / 360) * n - tex.x) / tex.w;
  const v = (((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n - tex.y) / tex.h;
  return new THREE.Vector3((u - 0.5) * WKM, (heightAt(u, v) / 1000) * EXAG + lift, (v - 0.5) * HKM);
};

const points = track.map((p) => place(p[0], p[1]));
const total = track[track.length - 1][2];
const segEnd = [0, 1, 2].map((s) => track.filter((p) => p[4] <= s).length - 1);

const indexAt = (dist: number) => {
  let lo = 0;
  let hi = track.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (track[m][2] < dist) lo = m + 1;
    else hi = m;
  }
  return lo;
};
const posAt = (dist: number) => {
  const i = indexAt(Math.min(total, Math.max(0, dist)));
  if (i === 0) return points[0].clone();
  const span = track[i][2] - track[i - 1][2] || 1;
  return points[i - 1].clone().lerp(points[i], Math.min(1, Math.max(0, (dist - track[i - 1][2]) / span)));
};

// ---------- 3D objects ----------
const terrainGeometry = () => {
  const g = new THREE.PlaneGeometry(WKM, HKM, dem.w - 1, dem.h - 1);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, (dem.v[i] / 1000) * EXAG);
  g.computeVertexNormals();
  // bake a north-west sun into vertex colours so the relief reads
  const nor = g.attributes.normal;
  const sun = new THREE.Vector3(-0.6, 0.65, -0.45).normalize();
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const l = Math.max(0, new THREE.Vector3().fromBufferAttribute(nor, i).dot(sun));
    col.set([0.55 + 1.55 * l, 0.55 + 1.55 * l, 0.6 + 1.45 * l], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
};

const RADIAL = 8;
const tube = (seg: number, radius: number) => {
  const from = seg === 0 ? 0 : segEnd[seg - 1];
  const a = track[from][2];
  const b = track[segEnd[seg]][2];
  const count = Math.ceil((b - a) / 0.03);
  const even = Array.from({ length: count + 1 }, (_, i) => posAt(a + ((b - a) * i) / count));
  const curve = new THREE.CatmullRomCurve3(even);
  return { a, b, count, geometry: new THREE.TubeGeometry(curve, count, radius, RADIAL, false) };
};

type View = { eye: THREE.Vector3; target: THREE.Vector3 };
const aim = (cam: THREE.PerspectiveCamera, v: View) => {
  cam.position.copy(v.eye);
  cam.lookAt(v.target);
  // shift the picture right to leave room for the stats card
  cam.setViewOffset(1920, 1080, -290, 40, 1920, 1080);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
};
const Rig: React.FC<{ view: View }> = ({ view }) => {
  aim(useThree((s) => s.camera) as THREE.PerspectiveCamera, view);
  return null;
};

const orbit = (target: THREE.Vector3, compass: number, elevation: number, dist: number): View => {
  const [a, e] = [(compass * Math.PI) / 180, (elevation * Math.PI) / 180];
  return {
    target,
    eye: target.clone().add(new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)).multiplyScalar(dist)),
  };
};

const centre = points.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / points.length);

// distance walked at each frame, pausing for lunch and camp
const [K0, K1] = [track[segEnd[0]][2], track[segEnd[1]][2]];
const walked = (f: number) =>
  interpolate(f, [75, 205, 230, 320, 370, 495], [0, K0, K0, K1, K1, total], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

export const TrekScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { delayRender, continueRender } = useDelayRender();
  const [handle] = useState(() => delayRender("trek texture"));
  const [map, setMap] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    new THREE.TextureLoader().load(staticFile("trek.jpg"), (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      setMap(t);
    });
  }, []);
  useEffect(() => {
    if (map) continueRender(handle);
  }, [map, handle, continueRender]);

  const ground = useMemo(terrainGeometry, []);
  const lines = useMemo(() => [0, 1, 2].map((s) => tube(s, 0.055)), []);
  const ghost = useMemo(() => [0, 1, 2].map((s) => tube(s, 0.018)), []);

  const dist = walked(frame);
  const idx = indexAt(dist);
  const now = track[idx];
  const seg = dist >= K1 && frame >= 345 ? 2 : dist >= K0 && frame >= 218 ? 1 : 0;
  const head = posAt(dist);
  const ease = Easing.inOut(Easing.cubic);
  const follow = interpolate(frame, [40, 125, 490, 545], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  const smooth = [-2.4, -1.6, -0.8, 0, 0.8, 1.6, 2.4].reduce((s, o) => s.add(posAt(walked(frame) + o)), new THREE.Vector3()).multiplyScalar(1 / 7);
  const wide = orbit(centre.clone(), 205 + frame * 0.04, 50, 31);
  const near = orbit(smooth, interpolate(frame, [75, 495], [255, 200]), 32, 8);
  const view: View = { eye: wide.eye.clone().lerp(near.eye, follow), target: wide.target.clone().lerp(near.target, follow) };

  // the same camera, used to pin HTML labels onto the terrain
  const lens = new THREE.PerspectiveCamera(36, 1920 / 1080, 0.1, 200);
  aim(lens, view);
  const screen = (v: THREE.Vector3) => {
    const p = v.clone().project(lens);
    return [((p.x + 1) / 2) * 1920, ((1 - p.y) / 2) * 1080];
  };

  const night = interpolate(frame, [318, 335, 355, 370], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const summary = frame >= 505;

  const pins = [
    { i: 0, name: "Start · Tà Năng", sub: `${track[0][3].toLocaleString("en-US")} m`, show: true },
    { i: segEnd[0], name: "Midday break", sub: `km ${stats.segKm[0]}`, show: frame >= 205 },
    { i: segEnd[1], name: "⛺ Camp", sub: "Night of Nov 23", show: frame >= 320 },
    { i: track.length - 1, name: "Finish · Phan Dũng", sub: `${track[track.length - 1][3]} m`, show: frame >= 495 },
  ];

  const prof = (km: number, alt: number) => `${760 + (1060 * km) / total},${1022 - ((alt - 200) / 1050) * 150}`;
  const walkedProfile = track.slice(0, idx + 1).filter((_, i) => i % 3 === 0 || i === idx);

  return (
    <AbsoluteFill style={{ background: "linear-gradient(#1b3358, #0a1424 55%)", fontFamily }}>
      <ThreeCanvas width={1920} height={1080} flat camera={{ fov: 36, near: 0.1, far: 200 }} gl={{ antialias: true }}>
        <Rig view={view} />
        <fog attach="fog" args={["#132745", 26, 55]} />
        {map && (
          <mesh geometry={ground}>
            <meshBasicMaterial map={map} vertexColors />
          </mesh>
        )}
        {[0, 1, 2].map((s) => {
          const l = lines[s];
          const frac = Math.min(1, Math.max(0, (dist - l.a) / (l.b - l.a)));
          l.geometry.setDrawRange(0, Math.round(l.count * frac) * RADIAL * 6);
          return (
            <React.Fragment key={s}>
              <mesh geometry={ghost[s].geometry}>
                <meshBasicMaterial color="#ffffff" transparent opacity={0.4} fog={false} />
              </mesh>
              <mesh geometry={l.geometry}>
                <meshBasicMaterial color={SEG_COLOR[s]} fog={false} />
              </mesh>
            </React.Fragment>
          );
        })}
        {!summary && (
          <mesh position={head}>
            <sphereGeometry args={[0.13, 24, 24]} />
            <meshBasicMaterial color="#ffffff" fog={false} />
          </mesh>
        )}
      </ThreeCanvas>

      <AbsoluteFill style={{ background: `rgba(10,16,60,${night * 0.55})` }} />

      {pins.filter((p) => p.show).map((p) => {
        const [x, y] = screen(points[p.i]);
        return (
          <div key={p.name} style={{ position: "absolute", left: x, top: y, transform: "translate(-50%, -100%)", textAlign: "center", color: C.white, textShadow: "0 0 6px #000, 0 2px 10px #000", whiteSpace: "nowrap" }}>
            <div style={{ fontSize: 28, fontWeight: 800 }}>{p.name}</div>
            <div style={{ fontSize: 20 }}>{p.sub}</div>
            <div style={{ width: 3, height: 44, background: C.white, margin: "4px auto 0" }} />
          </div>
        );
      })}

      <Panel style={{ left: 70, top: 130, width: 560, height: 880, padding: "46px 50px", boxSizing: "border-box" }}>
        <div style={{ fontSize: 24, fontWeight: 600, color: C.muted, letterSpacing: 3 }}>THE HIGHLIGHT · NOV 23–24</div>
        <div style={{ fontSize: 76, fontWeight: 800, lineHeight: 1.12, marginTop: 14 }}>
          Tà Năng –<br />Phan Dũng
        </div>
        {summary ? (
          <>
            <Stat value={`${stats.km} km`} label="on foot over two days" color={C.amber} size={88} />
            <Stat value={`${stats.up.toLocaleString("en-US")} m`} label="climbed" color={C.orange} size={88} />
            <Stat value={`${stats.down.toLocaleString("en-US")} m`} label="descended" color={C.coral} size={88} />
          </>
        ) : (
          <>
            <div style={{ fontSize: 30, fontWeight: 600, color: SEG_COLOR[seg], marginTop: 30 }}>
              {night > 0.5 ? "Night at camp" : SEG_NAME[seg]}
            </div>
            <Stat value={`${now[2].toFixed(1)} km`} label="walked" size={104} />
            <Stat value={`${now[3].toLocaleString("en-US")} m`} label="altitude" size={72} />
          </>
        )}
      </Panel>

      <Panel style={{ left: 690, top: 830, width: 1170, height: 220, borderRadius: 24 }} />
      <svg width={1920} height={1080} style={{ position: "absolute" }}>
        {[400, 800, 1200].map((a) => (
          <g key={a}>
            <line x1={760} x2={1820} y1={1022 - ((a - 200) / 1050) * 150} y2={1022 - ((a - 200) / 1050) * 150} stroke="rgba(255,255,255,0.15)" />
            <text x={750} y={1028 - ((a - 200) / 1050) * 150} textAnchor="end" fill={C.muted} fontSize={15}>{a}m</text>
          </g>
        ))}
        <polyline points={track.filter((_, i) => i % 4 === 0).map((p) => prof(p[2], p[3])).join(" ")} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth={2} />
        {[0, 1, 2].map((s) => {
          const part = walkedProfile.filter((p) => p[4] === s);
          return part.length > 1 ? (
            <polygon key={s} fill={SEG_COLOR[s]} points={`${prof(part[0][2], 200)} ${part.map((p) => prof(p[2], p[3])).join(" ")} ${prof(part[part.length - 1][2], 200)}`} />
          ) : null;
        })}
      </svg>
      <div style={{ position: "absolute", right: 18, bottom: 6, fontSize: 13, color: "rgba(255,255,255,0.6)" }}>
        Sentinel-2 cloudless by EOX · Terrain: AWS Terrain Tiles
      </div>
    </AbsoluteFill>
  );
};
