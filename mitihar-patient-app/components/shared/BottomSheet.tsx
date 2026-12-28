import React, { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { BackHandler, Keyboard, View, Pressable, StyleSheet, ScrollView, useWindowDimensions } from "react-native";
import Animated, {
  useSharedValue, useAnimatedStyle,
  withTiming, Easing, runOnJS,
} from "react-native-reanimated";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxHeight?: number;
  /** false when the content scrolls by itself, such as a wheel picker. */
  scroll?: boolean;
}

export function BottomSheet({ open, onClose, children, maxHeight, scroll = true }: BottomSheetProps) {
  const { height: screenHeight } = useWindowDimensions();
  const effectiveMaxHeight = maxHeight ?? screenHeight * 0.9;

  const translateY = useSharedValue(screenHeight);
  const backdropOpacity = useSharedValue(0);
  const [mounted, setMounted] = useState(open);

  // The app draws edge to edge, so the keyboard covers the sheet instead of pushing it up.
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    if (!open) { setKeyboard(0); return; }
    const subs = [
      Keyboard.addListener("keyboardDidShow", e => setKeyboard(e.endCoordinates.height)),
      Keyboard.addListener("keyboardDidHide", () => setKeyboard(0)),
    ];
    return () => subs.forEach(sub => sub.remove());
  }, [open]);

  // Android's Back button closes the sheet, not the screen behind it. Only while its
  // screen is in front: tabs stay mounted, and an open sheet there would swallow Back.
  const close = useRef(onClose);
  close.current = onClose;
  useFocusEffect(useCallback(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { close.current(); return true; });
    return () => sub.remove();
  }, [open]));

  useEffect(() => {
    if (open) {
      setMounted(true);
      backdropOpacity.value = withTiming(0.5, { duration: 250 });
      translateY.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
    } else {
      backdropOpacity.value = withTiming(0, { duration: 250 });
      translateY.value = withTiming(screenHeight, { duration: 280 }, (finished) => {
        if (finished) runOnJS(setMounted)(false);
      });
    }
  }, [open, screenHeight]);

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  if (!mounted) return null;

  return (
    <View style={StyleSheet.absoluteFillObject} pointerEvents={open ? "auto" : "none"}>
      {/* Backdrop */}
      <Animated.View style={[s.backdrop, backdropStyle]}>
        <Pressable style={StyleSheet.absoluteFillObject} onPress={onClose} />
      </Animated.View>

      {/* Sheet */}
      <Animated.View style={[s.sheet, { maxHeight: effectiveMaxHeight }, sheetStyle]}>
        {/* Drag handle */}
        <View style={s.handle} />
        {scroll ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[s.content, { paddingBottom: 32 + keyboard }]}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        ) : <View style={[s.content, { paddingBottom: 32 + keyboard }]}>{children}</View>}
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#000",
  },
  sheet: {
    position: "absolute",
    bottom: 0, left: 0, right: 0,
    backgroundColor: "#fff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    boxShadow: "0px -4px 16px rgba(0,0,0,0.12)",
  },
  handle: {
    width: 32, height: 4,
    backgroundColor: "#D1D5DB",
    borderRadius: 99,
    alignSelf: "center",
    marginTop: 10,
    marginBottom: 4,
  },
  content: { padding: 20, paddingBottom: 32 },
});
