import React from 'react';
import { LOGO_BOWL, LOGO_LEAF, LOGO_M } from './logoPaths';

export function Logo() {
  return (
    <svg viewBox="262 24 342 350" aria-hidden="true">
      <path fill="#fff" fillRule="evenodd" d={LOGO_M} />
      <path fill="#fff" fillRule="evenodd" d={LOGO_BOWL} />
      <path fill="#BFE3A8" fillRule="evenodd" d={LOGO_LEAF} />
    </svg>
  );
}

// [fill, grain] for breakfast, lunch and dinner. Same drawing as the patient app's bowl.
export type BowlColors = [string, string][];
const DAY_COLORS: BowlColors = [['var(--m-b)', '#1D6D77'], ['var(--m-l)', '#4A9EA4'], ['var(--m-d)', '#A3D0CC']];

const GRAIN = DAY_COLORS.map((_, layer) => {
  let r = 91 + layer * 977;
  const next = () => (r = (r * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 150 }, () => {
    const a = next() * Math.PI, x = next() * 220, y = 50 + next() * 110;
    return { x, y, d: `M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.cos(a) * 3).toFixed(1)} ${(Math.sin(a) * 3).toFixed(1)}` };
  });
});
/** Half the bowl's width at height y. */
const half = (y: number) => 100 * Math.sqrt(Math.max(0, 1 - ((y - 54) / 100) ** 2));

/** A bowl filled with the day's meals, in proportion to the day's target. */
export function Bowl({ kcal, target, colors = DAY_COLORS }: { kcal: number[]; target: number; colors?: BowlColors }) {
  const scale = 96 / Math.max(target, kcal.reduce((a, b) => a + b, 0), 1);
  let level = 154;
  const layers = kcal.map((k, i) => ({ i, y: (level -= k * scale) })).filter((_, i) => kcal[i] > 0);
  const top = layers[layers.length - 1];

  return (
    <svg viewBox="0 0 220 182" aria-hidden="true">
      <defs>
        <linearGradient id="bowl-shade">
          <stop stopColor="#01333A" stopOpacity=".42" /><stop offset=".24" stopColor="#01333A" stopOpacity="0" />
          <stop offset=".72" stopColor="#01333A" stopOpacity="0" /><stop offset="1" stopColor="#01333A" stopOpacity=".36" />
        </linearGradient>
        <radialGradient id="bowl-shadow">
          <stop stopColor="#01262C" stopOpacity=".34" /><stop offset="1" stopColor="#01262C" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="110" cy="170" rx="88" ry="11" fill="url(#bowl-shadow)" />
      <path d="M74 146Q80 166 76 169H144Q140 166 146 146Z" fill="#A9C8C4" />
      <path d="M76 169A34 5 0 0 0 144 169Z" fill="#8FB4B0" />
      <g transform="translate(168 52) scale(.42) translate(-524 -274)"><path d={LOGO_LEAF} fill="#67a75a" fillRule="evenodd" /></g>
      <path d="M10 54A100 100 0 0 0 210 54Z" fill="#DCEBE8" />
      <ellipse cx="110" cy="54" rx="100" ry="19" fill="#C3D9D5" />
      {[...layers].reverse().map(({ i, y }) => {
        const w = half(y);
        const grain = GRAIN[i].filter(g => {
          const dx = (g.x - 110) / w;
          return Math.abs(dx) < 1 && Math.hypot(g.x - 110, g.y - 54) < 95 && g.y > y + w * 0.19 * Math.sqrt(1 - dx * dx) + 2;
        });
        return (
          <React.Fragment key={i}>
            <path d={`M${110 - w} ${y}A${w} ${w * 0.19} 0 0 0 ${110 + w} ${y}A100 100 0 0 1 ${110 - w} ${y}Z`} style={{ fill: colors[i][0] }} />
            <path d={grain.map(g => g.d).join('')} stroke={colors[i][1]} strokeWidth="2.4" strokeLinecap="round" opacity=".55" />
          </React.Fragment>
        );
      })}
      {top && (
        <>
          <ellipse cx="110" cy={top.y} rx={Math.max(0, half(top.y) - 1)} ry={half(top.y) * 0.19} fill={colors[top.i][1]} />
          <ellipse cx="110" cy={top.y + 1} rx={half(top.y) * 0.8} ry={half(top.y) * 0.13} fill="#fff" opacity=".16" />
        </>
      )}
      <path d="M10 54A100 100 0 0 0 210 54A100 19 0 0 1 10 54Z" fill="url(#bowl-shade)" />
      <path d="M29 78Q40 118 70 138" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" opacity=".5" />
      <ellipse cx="110" cy="54" rx="100" ry="19" fill="none" stroke="#fff" strokeWidth="5" />
      <ellipse cx="110" cy="54" rx="101.5" ry="20.5" fill="none" stroke="#9FC0BC" strokeWidth="1.5" />
    </svg>
  );
}
