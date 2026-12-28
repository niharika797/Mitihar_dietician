// A weight picker: one wheel for whole kilograms, one for tenths.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated, FlatList, Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { colors } from "../constants/theme";

const ROW = 52;
const SIDE_ROWS = 2; // visible above and below the selected number

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

const Item = React.memo(function Item({ label, index, side, y, onPress }: {
  label: string; index: number; side: "flex-start" | "flex-end"; y: Animated.Value; onPress: (index: number) => void;
}) {
  // React Native's own Animated, on the native driver: Reanimated restyled every row in
  // each frame, which took 100 ms a frame on the Vivo test phone.
  const style = useMemo(() => {
    const at = (rows: number[]) => rows.map(n => (index + n) * ROW);
    return {
      opacity: y.interpolate({ inputRange: at([-3, -2, -1, 0, 1, 2, 3]), outputRange: [0, 0.25, 0.5, 1, 0.5, 0.25, 0], extrapolate: "clamp" }),
      transform: [{ scale: y.interpolate({ inputRange: at([-2, -1, 0, 1, 2]), outputRange: [0.5, 0.62, 1, 0.62, 0.5], extrapolate: "clamp" }) }],
    };
  }, [y, index]);
  return (
    <Pressable style={[s.item, { alignItems: side }]} onPress={() => onPress(index)}>
      <Animated.Text style={[s.number, style]}>{label}</Animated.Text>
    </Pressable>
  );
});

function Wheel({ labels, index, width, side, onChange, onMoving, onPressSelected }: {
  labels: string[]; index: number; width: number; side: "flex-start" | "flex-end";
  onChange: (index: number) => void; onMoving: (moving: boolean) => void; onPressSelected: () => void;
}) {
  const list = useRef<FlatList<string>>(null);
  const reduced = useReducedMotion();
  const [y] = useState(() => new Animated.Value(index * ROW));
  const passed = useRef(index);
  const rest = useRef(index); // where the wheel stands when it isn't moving
  const moving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastTick = useRef(0);
  const last = labels.length - 1;

  // Changed from outside, by a tap or by the limits: turn the wheel to it.
  useEffect(() => {
    if (moving.current || rest.current === index) return;
    rest.current = index;
    list.current?.scrollToOffset({ offset: index * ROW, animated: !reduced });
  });
  useEffect(() => () => clearTimeout(timer.current), []);

  const begin = () => {
    clearTimeout(timer.current);
    if (!moving.current) { moving.current = true; onMoving(true); }
  };
  const keepMoving = () => clearTimeout(timer.current);
  const settle = (offset: number) => {
    clearTimeout(timer.current);
    if (!moving.current) return;
    moving.current = false;
    rest.current = Math.min(last, Math.max(0, Math.round(offset / ROW)));
    // Touching a spinning wheel can stop it between two numbers.
    if (Math.abs(offset - rest.current * ROW) > 1) list.current?.scrollToOffset({ offset: rest.current * ROW, animated: !reduced });
    onChange(rest.current);
    onMoving(false);
  };
  // A finger lifted exactly on a number starts no momentum, so nothing else would end the move.
  const release = (e: ScrollEvent) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(settle, 200, e.nativeEvent.contentOffset.y);
  };
  // A light tick for each number that passes, at most one every 60 ms.
  const tick = useRef((e: ScrollEvent) => {
    const now = Math.round(e.nativeEvent.contentOffset.y / ROW);
    if (now === passed.current) return;
    passed.current = now;
    if (!moving.current || Date.now() - lastTick.current < 60) return;
    lastTick.current = Date.now();
    Haptics.selectionAsync();
  });
  const onScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y } } }],
    { useNativeDriver: true, listener: (e: ScrollEvent) => tick.current(e) },
  ), [y]);

  const press = useRef<(i: number) => void>(() => {});
  press.current = i => { if (moving.current) return; if (i === index) onPressSelected(); else onChange(i); };
  const onPress = useCallback((i: number) => press.current(i), []);

  return (
    <Animated.FlatList
      ref={list}
      style={{ width, height: ROW * (2 * SIDE_ROWS + 1), flexGrow: 0 }}
      contentContainerStyle={{ paddingVertical: ROW * SIDE_ROWS }}
      data={labels}
      keyExtractor={label => label}
      renderItem={({ item, index: i }) => <Item label={item} index={i} side={side} y={y} onPress={onPress} />}
      getItemLayout={(_, i) => ({ length: ROW, offset: ROW * i, index: i })}
      initialScrollIndex={index}
      initialNumToRender={2 * SIDE_ROWS + 1}
      windowSize={9}
      snapToInterval={ROW}
      showsVerticalScrollIndicator={false}
      overScrollMode="never"
      onScroll={onScroll}
      onScrollBeginDrag={begin}
      onScrollEndDrag={release}
      onMomentumScrollBegin={keepMoving}
      onMomentumScrollEnd={(e: ScrollEvent) => settle(e.nativeEvent.contentOffset.y)}
      scrollEventThrottle={16}
    />
  );
}

const TENTHS = Array.from({ length: 10 }, (_, i) => String(i));

interface WeightWheelProps {
  /** Kilograms, to one decimal. */
  value: number;
  /** Whole kilograms, both included. */
  min: number;
  max: number;
  onChange: (kg: number) => void;
  /** True while a wheel turns: `value` is the old number until then. */
  onMoving: (moving: boolean) => void;
  /** The selected number was tapped. */
  onType: () => void;
}

/** Give it a new `key` to start over from another value. */
export function WeightWheel({ value, min, max, onChange, onMoving, onType }: WeightWheelProps) {
  const wholes = useMemo(() => Array.from({ length: max - min + 1 }, (_, i) => String(min + i)), [min, max]);
  const turning = useRef({ whole: false, tenth: false });

  // Counted in tenths, so nothing is lost to rounding. Kept in a ref because both
  // wheels can stop before the next render.
  const tenths = useRef(0);
  tenths.current = Math.round(value * 10);
  const set = (next: number) => {
    tenths.current = Math.min(max * 10, Math.max(min * 10, next));
    onChange(tenths.current / 10);
  };
  const move = (wheel: "whole" | "tenth") => (on: boolean) => {
    turning.current[wheel] = on;
    onMoving(turning.current.whole || turning.current.tenth);
  };

  // For screen readers each wheel is one slider: a swipe changes it by one step.
  const slider = (label: string, step: number) => ({
    accessible: true,
    accessibilityRole: "adjustable" as const,
    accessibilityLabel: label,
    accessibilityValue: { text: `${value.toFixed(1)} kilograms` },
    accessibilityActions: [{ name: "increment" }, { name: "decrement" }, { name: "activate", label: "Type the weight" }],
    onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
      const action = e.nativeEvent.actionName;
      if (action === "activate") onType();
      else set(tenths.current + (action === "increment" ? step : -step));
    },
  });

  return (
    <View style={s.wheels}>
      <View style={s.band} pointerEvents="none" />
      <View {...slider("Weight, whole kilograms", 10)}>
        <Wheel
          labels={wholes} width={112} side="flex-end" index={Math.floor(tenths.current / 10) - min}
          onChange={i => set((min + i) * 10 + tenths.current % 10)} onMoving={move("whole")} onPressSelected={onType}
        />
      </View>
      <Text style={s.number} importantForAccessibility="no" accessibilityElementsHidden>.</Text>
      <View {...slider("Weight, tenths of a kilogram", 1)}>
        <Wheel
          labels={TENTHS} width={72} side="flex-start" index={tenths.current % 10}
          onChange={i => set(Math.floor(tenths.current / 10) * 10 + i)} onMoving={move("tenth")} onPressSelected={onType}
        />
      </View>
      <Text style={s.unit} importantForAccessibility="no" accessibilityElementsHidden>kg</Text>
    </View>
  );
}

const s = StyleSheet.create({
  wheels: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  band:   { position: "absolute", left: 0, right: 0, top: ROW * SIDE_ROWS, height: ROW, borderRadius: 14, backgroundColor: colors.teal[100] },
  item:   { height: ROW, paddingHorizontal: 6, justifyContent: "center" },
  number: { fontSize: 36, lineHeight: 44, fontFamily: "Inter_600SemiBold", color: colors.teal[900], fontVariant: ["tabular-nums"] },
  unit:   { fontSize: 15, fontFamily: "Inter_400Regular", color: colors.teal.muted, marginLeft: 4 },
});
