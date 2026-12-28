// The day's food as layers in a glass bowl: breakfast, lunch, dinner, then
// extras. The logo's leaf grows at the rim with each meal chosen.
import React, { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "react-native-reanimated";
import Svg, {
  Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop,
} from "react-native-svg";
import { colors } from "../constants/theme";
import { LOGO_GREEN, LOGO_LEAF } from "./logoPaths";

const RIM = 54;
const BASE = 154;
const FULL = 96; // height of a 100% day, just under the rim
const FILL_MS = 750;
const BOWL = "M10 54A100 100 0 0 0 210 54Z";

const LAYERS = [
  { fill: colors.meal.Breakfast, light: "#1D6D77" },
  { fill: colors.meal.Lunch,     light: "#4A9EA4" },
  { fill: colors.meal.Dinner,    light: "#A3D0CC" },
  { fill: colors.meal.extra,     light: "#8CC47F" },
];

// Grain texture: 150 short strokes per layer.
const GRAIN = LAYERS.map((_, layer) => {
  let r = 91 + layer * 977;
  const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 150 }, () => {
    const a = rand() * Math.PI;
    const x = rand() * 220;
    const y = 50 + rand() * 110;
    return { x, y, d: `M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.cos(a) * 3).toFixed(1)} ${(Math.sin(a) * 3).toFixed(1)}` };
  });
});

const halfWidth = (y: number) => 100 * Math.sqrt(Math.max(0, 1 - ((y - RIM) / 100) ** 2));

// Everything in the bowl below a surface: the surface's front curve, then the glass.
const below = (y: number) => {
  const w = halfWidth(y);
  return `M${110 - w} ${y}A${w} ${w * 0.19} 0 0 0 ${110 + w} ${y}A100 100 0 0 1 ${110 - w} ${y}Z`;
};

// One path of the grains inside a layer. Filtered here because react-native-svg
// draws the wrong side of a moving clipPath on Android.
const grain = (layer: number, surface: number) => {
  const w = halfWidth(surface);
  return GRAIN[layer]
    .filter(({ x, y }) => {
      const dx = (x - 110) / w;
      return Math.abs(dx) < 1
        && Math.hypot(x - 110, y - RIM) < 95
        && y > surface + w * 0.19 * Math.sqrt(1 - dx * dx) + 2;
    })
    .map(p => p.d)
    .join("");
};

/** Surface height of each layer, bottom up. Empty layers are left out, and a day over target stops at the rim. */
export function bowlSurfaces(kcal: number[], target: number): { layer: number; y: number }[] {
  const scale = FULL / Math.max(target, kcal.reduce((a, b) => a + b, 0), 1);
  const out: { layer: number; y: number }[] = [];
  let y = BASE;
  kcal.forEach((k, layer) => {
    if (k > 0.5) out.push({ layer, y: (y -= k * scale) });
  });
  return out;
}

interface GlassBowlProps {
  /** Breakfast, lunch, dinner, extras. */
  kcal: [number, number, number, number];
  target: number;
  mealsChosen: number;
  width: number;
}

export default function GlassBowl({ kcal, target, mealsChosen, width }: GlassBowlProps) {
  const reduced = useReducedMotion();
  const goal = [...kcal, mealsChosen / 3];
  const goalKey = goal.join();
  const [shown, setShown] = useState(() => goal.map(() => 0));
  const shownRef = useRef(shown);

  useEffect(() => {
    const from = shownRef.current;
    const start = performance.now();
    let raf = 0;
    const frame = () => {
      const t = reduced ? 1 : Math.min(1, (performance.now() - start) / FILL_MS);
      const eased = 1 - (1 - t) ** 3;
      shownRef.current = goal.map((v, i) => from[i] + (v - from[i]) * eased);
      setShown(shownRef.current);
      if (t < 1) raf = requestAnimationFrame(frame);
    };
    frame();
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalKey, reduced]);

  const leaf = shown[4];
  const surfaces = bowlSurfaces(shown.slice(0, 4), target);
  const top = surfaces[surfaces.length - 1];
  const topW = top ? halfWidth(top.y) : 0;

  return (
    <Svg width={width} height={(width * 182) / 220} viewBox="0 0 220 182">
      <Defs>
        <LinearGradient id="shade" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#01333A" stopOpacity={0.42} />
          <Stop offset="0.24" stopColor="#01333A" stopOpacity={0} />
          <Stop offset="0.72" stopColor="#01333A" stopOpacity={0} />
          <Stop offset="1" stopColor="#01333A" stopOpacity={0.36} />
        </LinearGradient>
        <RadialGradient id="shadow" cx="50%" cy="50%" rx="50%" ry="50%">
          <Stop offset="0" stopColor={colors.teal[700]} stopOpacity={0.3} />
          <Stop offset="1" stopColor={colors.teal[700]} stopOpacity={0} />
        </RadialGradient>
      </Defs>

      <Ellipse cx={110} cy={170} rx={88} ry={11} fill="url(#shadow)" />
      <Path d="M74 146Q80 166 76 169H144Q140 166 146 146Z" fill="#A9C8C4" />
      <Path d="M76 169A34 5 0 0 0 144 169Z" fill="#8FB4B0" />

      {leaf > 0.01 && (
        <G transform={`translate(168 52) rotate(${(1 - leaf) * 50}) scale(${0.42 * leaf}) translate(-524 -274)`}>
          <Path d={LOGO_LEAF} fill={LOGO_GREEN} fillRule="evenodd" />
        </G>
      )}

      <Path d={BOWL} fill="#DCEBE8" />
      <Ellipse cx={110} cy={RIM} rx={100} ry={19} fill="#C3D9D5" />

      {/* Top layer first: each lower one covers the part below its own surface. */}
      {[...surfaces].reverse().map(({ layer, y }) => (
        <G key={layer}>
          <Path d={below(y)} fill={LAYERS[layer].fill} />
          <Path d={grain(layer, y)} stroke={LAYERS[layer].light} strokeWidth={2.4} strokeLinecap="round" opacity={0.55} fill="none" />
        </G>
      ))}
      {top && (
        <>
          <Ellipse cx={110} cy={top.y} rx={Math.max(0, topW - 1)} ry={topW * 0.19} fill={LAYERS[top.layer].light} />
          <Ellipse cx={110} cy={top.y + 1} rx={topW * 0.8} ry={topW * 0.13} fill="#fff" opacity={0.16} />
        </>
      )}

      <Path d="M10 54A100 100 0 0 0 210 54A100 19 0 0 1 10 54Z" fill="url(#shade)" />
      <Path d="M29 78Q40 118 70 138" fill="none" stroke="#fff" strokeWidth={7} strokeLinecap="round" opacity={0.5} />
      <Ellipse cx={110} cy={RIM} rx={100} ry={19} fill="none" stroke="#fff" strokeWidth={5} />
      <Ellipse cx={110} cy={RIM} rx={101.5} ry={20.5} fill="none" stroke="#9FC0BC" strokeWidth={1.5} />
    </Svg>
  );
}
