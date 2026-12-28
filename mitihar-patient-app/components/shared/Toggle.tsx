import React from "react";
import { Pressable, View, StyleSheet } from "react-native";
import Animated, { useSharedValue, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { colors } from "../../constants/theme";

interface ToggleProps {
  value: boolean;
  onToggle: (next: boolean) => void;
  size?: "sm" | "md";
  label?: string;
}

export function Toggle({ value, onToggle, size = "md", label }: ToggleProps) {
  const trackW = size === "sm" ? 40 : 48;
  const trackH = size === "sm" ? 22 : 26;
  const knobSz = trackH - 6;
  const knobOn = trackW - knobSz - 3;

  const knobX = useSharedValue(value ? knobOn : 3);

  React.useEffect(() => {
    knobX.value = withTiming(value ? knobOn : 3, { duration: 180 });
  }, [value]);

  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: knobX.value }],
  }));

  return (
    <Pressable
      onPress={() => onToggle(!value)}
      hitSlop={12}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      style={[
        s.track,
        { width: trackW, height: trackH, borderRadius: trackH / 2 },
        { backgroundColor: value ? colors.teal[700] : colors.teal[400] },
      ]}
    >
      <Animated.View
        style={[
          s.knob,
          { width: knobSz, height: knobSz, borderRadius: knobSz / 2, top: 3 },
          knobStyle,
        ]}
      />
    </Pressable>
  );
}

const s = StyleSheet.create({
  track: { justifyContent: "center" },
  knob:  {
    position: "absolute",
    backgroundColor: "#fff",
    boxShadow: "0px 1px 2px rgba(0,0,0,0.2)",
  },
});
