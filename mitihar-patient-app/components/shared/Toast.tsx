import React, { createContext, useContext, useState, useCallback, useRef } from "react";
import { View, Text, StyleSheet } from "react-native";
import Animated, { useSharedValue, useAnimatedStyle, withSpring, withDelay, withTiming, runOnJS } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CheckCircle, XCircle, Info } from "../../lib/icons";
import { colors } from "../../constants/theme";

type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const ICONS = {
  success: <CheckCircle size={20} color={colors.teal[700]} />,
  error:   <XCircle     size={20} color={colors.error} />,
  info:    <Info        size={20} color={colors.teal[700]} />,
};

function ToastItem({ item, onDone }: { item: ToastItem; onDone: () => void }) {
  const translateY = useSharedValue(-80);
  const opacity    = useSharedValue(0);

  React.useEffect(() => {
    translateY.value = withSpring(0, { damping: 14, stiffness: 180 });
    opacity.value    = withTiming(1, { duration: 200 });

    // Auto-dismiss after 2.8 s
    const timer = setTimeout(() => {
      opacity.value    = withTiming(0, { duration: 200 });
      translateY.value = withTiming(-80, { duration: 200 }, (done) => {
        if (done) runOnJS(onDone)();
      });
    }, 2800);

    return () => clearTimeout(timer);
  }, []);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  return (
    <Animated.View style={[s.toast, style]} accessibilityLiveRegion="polite">
      {ICONS[item.type]}
      <Text style={s.msg} numberOfLines={3}>
        {item.message}
      </Text>
    </Animated.View>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counter = useRef(0);
  const { top } = useSafeAreaInsets();

  const showToast = useCallback((message: string, type: ToastType = "info") => {
    const id = ++counter.current;
    setToasts(prev => [...prev, { id, message, type }]);
  }, []);

  const removeToast = useCallback((id: number) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <View style={[s.container, { top: top + 8 }]} pointerEvents="none">
        {toasts.map(t => (
          <ToastItem key={t.id} item={t} onDone={() => removeToast(t.id)} />
        ))}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

const s = StyleSheet.create({
  container: {
    position: "absolute",
    left: 12, right: 12,
    zIndex: 9999,
    gap: 8,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: "#fff",
    boxShadow: "0px 4px 16px rgba(0,0,0,0.18)",
  },
  msg: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: colors.teal[900],
    lineHeight: 20,
  },
});
