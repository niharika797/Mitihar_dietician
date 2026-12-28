// The two charts of the Progress tab: weight over time, and the days with food logged.
import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Polyline, Text as SvgText } from "react-native-svg";
import { Check } from "../lib/icons";
import { colors } from "../constants/theme";
import type { WeeklyReport, WeightEntry } from "../types";

const day = (date: string) => new Date(`${date}T12:00:00`); // noon: the date never shifts with the timezone
export const shortDate = (date: string) => day(date).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

const H = 150, TOP = 30, BOTTOM = 34, SIDE = 28;

/** Needs at least two entries, oldest first. */
export function WeightChart({ entries }: { entries: WeightEntry[] }) {
  const [width, setWidth] = useState(0);
  const first = entries[0], last = entries[entries.length - 1];
  const kgs = entries.map(e => e.weight_kg);
  const min = Math.min(...kgs), range = Math.max(...kgs) - min;
  const t0 = day(first.date).getTime(), span = day(last.date).getTime() - t0;
  const points = entries.map(e => ({
    x: SIDE + (span ? (day(e.date).getTime() - t0) / span : 0.5) * (width - 2 * SIDE),
    y: range ? H - BOTTOM - ((e.weight_kg - min) / range) * (H - TOP - BOTTOM) : (TOP + H - BOTTOM) / 2,
  }));

  return (
    <View
      style={{ height: H, marginHorizontal: 12 }}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Weight from ${first.weight_kg} kilograms on ${shortDate(first.date)} to ${last.weight_kg} kilograms on ${shortDate(last.date)}`}
    >
      {width > 0 && (
        <Svg width={width} height={H}>
          <Line x1={8} x2={width - 8} y1={H - 24} y2={H - 24} stroke={colors.teal[200]} />
          <Polyline points={points.map(p => `${p.x},${p.y}`).join(" ")} fill="none" stroke={colors.teal[700]} strokeWidth={2.5} strokeLinejoin="round" />
          {points.map((p, i) => <Circle key={entries[i].date} cx={p.x} cy={p.y} r={4.5} fill={colors.teal[700]} />)}
          {/* Only the ends are labelled, so labels never overlap. */}
          {[0, entries.length - 1].map(i => (
            <React.Fragment key={i}>
              <SvgText x={points[i].x} y={points[i].y - 12} fontSize={13} fontFamily="Inter_600SemiBold" fill={colors.teal[900]} textAnchor="middle">
                {entries[i].weight_kg}
              </SvgText>
              <SvgText x={points[i].x} y={H - 6} fontSize={12} fontFamily="Inter_400Regular" fill={colors.teal.muted} textAnchor="middle">
                {shortDate(entries[i].date)}
              </SvgText>
            </React.Fragment>
          ))}
        </Svg>
      )}
    </View>
  );
}

/** Which of the days had food logged. No calories: this report leaves out chosen meals, so they would disagree with Home. */
export function WeekDays({ report }: { report: WeeklyReport }) {
  const days = Object.entries(report).map(([date, d]) => ({ date, logged: d.calories_consumed > 0 }));
  return (
    <View
      style={s.week}
      accessible
      accessibilityRole="image"
      accessibilityLabel={days.map(({ date, logged }) =>
        `${day(date).toLocaleDateString("en-IN", { weekday: "long" })}, ${logged ? "food logged" : "nothing logged"}`).join(". ")}
    >
      {days.map(({ date, logged }) => (
        <View key={date} style={s.col}>
          <View style={[s.box, logged && { backgroundColor: colors.teal[700] }]}>
            {logged && <Check size={18} color="#fff" />}
          </View>
          <Text style={s.day}>{day(date).toLocaleDateString("en-IN", { weekday: "short" })}</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  week: { flexDirection: "row", gap: 8, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20 },
  col:  { flex: 1, alignItems: "center" },
  box:  { alignSelf: "stretch", height: 44, borderRadius: 12, backgroundColor: colors.teal[100], alignItems: "center", justifyContent: "center" },
  day:  { fontSize: 12, fontFamily: "Inter_400Regular", color: colors.teal.muted, marginTop: 6 },
});
