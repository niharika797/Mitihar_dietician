/**
 * Animated Mityahar logo shown on launch, then onFinish().
 *
 *     0ms  bowl rises in
 *   250ms  M grows out of the bowl
 *   600ms  leaf sprouts from its stem
 *   750ms  letters pop up one by one
 *  1150ms  tagline fades in
 *  1850ms  screen fades out, onFinish() at 2100ms
 */
import React, { useEffect } from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import {
  LOGO_BOWL, LOGO_GREEN, LOGO_LEAF, LOGO_LETTERS, LOGO_M, LOGO_TAGLINE, LOGO_TEAL, LOGO_VIEWBOX,
} from "./logoPaths";

// Hoisted to a plain boolean: the withTiming callback below is a worklet and
// runs on the UI thread, where it can only close over serializable values —
// referencing the `Platform` module inside it throws "Platform is not defined".
const IS_WEB = Platform.OS === "web";

const FADE_AT = 1850;
const FADE_MS = 250;

type Motion = "rise" | "grow" | "sprout" | "fade";

// Where each motion pivots, as a share of the 900x640 logo.
const ORIGIN: Record<Motion, string> = {
  rise:   "50% 50%",
  grow:   "48% 41%", // M meets the bowl
  sprout: "58% 43%", // foot of the leaf's stem
  fade:   "50% 50%",
};

function Part({ d, color, motion, delay }: { d: string; color: string; motion: Motion; delay: number }) {
  const p = useSharedValue(0);

  useEffect(() => {
    p.value = withDelay(delay, motion === "sprout"
      ? withSpring(1, { mass: 1, damping: 14, stiffness: 150 })
      : withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }));
  }, []);

  const style = useAnimatedStyle(() => {
    const v = p.value;
    if (motion === "grow")   return { opacity: v > 0 ? 1 : 0, transform: [{ scaleY: v }] };
    if (motion === "sprout") return { opacity: v > 0 ? 1 : 0, transform: [{ rotate: `${(1 - v) * 70}deg` }, { scale: v }] };
    if (motion === "rise")   return { opacity: v, transform: [{ translateY: (1 - v) * 24 }] };
    return { opacity: v };
  });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: ORIGIN[motion] }, style]}>
      <Svg width="100%" height="100%" viewBox={LOGO_VIEWBOX}><Path d={d} fill={color} fillRule="evenodd" /></Svg>
    </Animated.View>
  );
}

export default function SplashAnimation({ onFinish }: { onFinish: () => void }) {
  const { width } = useWindowDimensions();
  const screenOp = useSharedValue(1);
  const rootStyle = useAnimatedStyle(() => ({ opacity: screenOp.value }));

  useEffect(() => {
    screenOp.value = withDelay(FADE_AT, withTiming(0, { duration: FADE_MS }, (done) => {
      // Native only — see the web branch below for why.
      if (done && !IS_WEB) runOnJS(onFinish)();
    }));

    // On web, reanimated drives animations off requestAnimationFrame, which the
    // browser suspends whenever the tab is backgrounded or not compositing. The
    // withTiming completion callback above then never fires and the splash never
    // hands off — the app is stuck here forever. setTimeout keeps running in
    // background tabs (throttled, not suspended), so it is the reliable trigger.
    if (IS_WEB) {
      const t = setTimeout(onFinish, FADE_AT + FADE_MS);
      return () => clearTimeout(t);
    }
  }, []);

  return (
    <Animated.View style={[s.root, rootStyle]}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel="Mityahar, Personalized Nutrition"
        style={{ width: Math.min(width * 0.78, 360), aspectRatio: 900 / 640 }}
      >
        <Part d={LOGO_M} color={LOGO_TEAL} motion="grow" delay={250} />
        <Part d={LOGO_BOWL} color={LOGO_TEAL} motion="rise" delay={0} />
        <Part d={LOGO_LEAF} color={LOGO_GREEN} motion="sprout" delay={600} />
        {LOGO_LETTERS.map((d, i) => (
          <Part key={i} d={d} color={LOGO_TEAL} motion="rise" delay={750 + i * 40} />
        ))}
        <Part d={LOGO_TAGLINE} color={LOGO_GREEN} motion="fade" delay={1150} />
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  root: { ...StyleSheet.absoluteFillObject, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
});
