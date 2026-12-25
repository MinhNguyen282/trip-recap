import React from "react";
import { loadFont } from "@remotion/google-fonts/BeVietnamPro";

export const { fontFamily } = loadFont("normal", {
  weights: ["400", "600", "800"],
  subsets: ["latin", "vietnamese"],
});

export const C = {
  bg: "#0a1424",
  white: "#f6f8fc",
  muted: "#a9b9d3",
  teal: "#46e0d6",
  coral: "#ff6b6b",
  amber: "#ffc857",
  orange: "#ff934f",
};

export const Panel: React.FC<{ style?: React.CSSProperties; children?: React.ReactNode }> = ({ style, children }) => (
  <div
    style={{
      position: "absolute",
      background: "rgba(8,17,33,0.86)",
      border: "1px solid rgba(255,255,255,0.10)",
      borderRadius: 32,
      boxShadow: "0 24px 70px rgba(0,0,0,0.45)",
      color: C.white,
      fontFamily,
      ...style,
    }}
  >
    {children}
  </div>
);

export const Stat: React.FC<{ value: string; label: string; color?: string; size?: number }> = ({
  value,
  label,
  color = C.white,
  size = 96,
}) => (
  <div style={{ marginTop: 18 }}>
    <div style={{ fontSize: size, fontWeight: 800, color, lineHeight: 1.1, fontVariantNumeric: "tabular-nums" }}>{value}</div>
    <div style={{ fontSize: 28, color: C.muted }}>{label}</div>
  </div>
);
