import React from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Constants from "expo-constants";
import { Image } from "expo-image";
import { ExternalLink } from "../../lib/icons";
import { useToast } from "../../components/shared";
import { r } from "../../components/MealRow";
import { BackHeader, t } from "../../components/TealTop";
import { colors } from "../../constants/theme";

const LINKS = [
  { label: "Privacy policy",   sub: "mitihar.com/privacy",  url: "https://mitihar.com/privacy" },
  { label: "Terms of service", sub: "mitihar.com/terms",    url: "https://mitihar.com/terms" },
  { label: "Contact support",  sub: "support@mitihar.com",  url: "mailto:support@mitihar.com" },
];

export default function AboutScreen() {
  const { showToast } = useToast();

  return (
    <View style={t.root}>
      <BackHeader label="Profile" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={[t.top, s.top]}>
          <View style={{ flex: 1 }}>
            <Text style={t.title} accessibilityRole="header">Mitihar</Text>
            <Text style={t.sub}>Your AI-powered Indian diet companion</Text>
            <Text style={t.sub}>Version {Constants.expoConfig?.version}</Text>
          </View>
          <Image source={require("../../assets/images/icon.png")} style={s.logo} accessible={false} />
        </View>

        <Text style={t.section} accessibilityRole="header">Medical disclaimer</Text>
        <Text style={t.note}>
          Mitihar provides general dietary information and personalised meal plans created by certified
          dieticians. This app is not a substitute for professional medical advice, diagnosis, or
          treatment. Always seek the guidance of your physician or other qualified health provider
          with any questions you may have regarding a medical condition.
        </Text>

        <Text style={t.section} accessibilityRole="header">Help and legal</Text>
        {LINKS.map(link => (
          <Pressable
            key={link.label}
            style={r.row}
            onPress={() => Linking.openURL(link.url).catch(() => showToast(`Your phone couldn't open ${link.sub}`, "error"))}
            android_ripple={{ color: colors.teal[200] }}
            accessibilityRole="link"
          >
            <View style={{ flex: 1 }}>
              <Text style={r.title}>{link.label}</Text>
              <Text style={r.sub}>{link.sub}</Text>
            </View>
            <ExternalLink size={18} color={colors.teal.muted} />
          </Pressable>
        ))}

        <Text style={[t.note, { paddingTop: 20 }]}>© {new Date().getFullYear()} Mitihar. All rights reserved.</Text>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  top:  { flexDirection: "row", alignItems: "center", paddingRight: 20 },
  logo: { width: 64, height: 64, borderRadius: 16 },
});
