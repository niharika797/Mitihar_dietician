import React from "react";
import { StyleSheet, View } from "react-native";
import { Picker } from "@react-native-picker/picker";
import { colors } from "../constants/theme";
import { MAX_AGE, MIN_AGE } from "../utils/body";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));
const NEWEST = new Date().getFullYear() - MIN_AGE;
const YEARS = Array.from({ length: MAX_AGE - MIN_AGE + 1 }, (_, i) => String(NEWEST - i));

export type BirthDate = { day: string; month: string; year: string };

export function BirthDatePicker({ value, onChange }: { value: BirthDate; onChange: (v: BirthDate) => void }) {
  const wheel = (part: keyof BirthDate, label: string, hint: string, items: { label: string; value: string }[]) => (
    <View style={s.wrap}>
      <Picker selectedValue={value[part]} onValueChange={v => onChange({ ...value, [part]: v })} style={s.picker} accessibilityLabel={label}>
        <Picker.Item label={hint} value="" />
        {items.map(i => <Picker.Item key={i.value} {...i} />)}
      </Picker>
    </View>
  );
  return (
    <View style={s.row}>
      {wheel("day", "Birth day", "Day", DAYS.map(d => ({ label: d, value: d })))}
      {wheel("month", "Birth month", "Month", MONTHS.map((m, i) => ({ label: m, value: String(i + 1) })))}
      {wheel("year", "Birth year", "Year", YEARS.map(y => ({ label: y, value: y })))}
    </View>
  );
}

const s = StyleSheet.create({
  row:    { flexDirection: "row", gap: 8 },
  wrap:   { flex: 1, borderWidth: 1.5, borderColor: colors.teal[300], borderRadius: 14, overflow: "hidden" },
  picker: { height: 52, color: colors.teal[900] },
});
