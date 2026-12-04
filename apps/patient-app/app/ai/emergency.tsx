import { useEffect } from "react";
import { BackHandler, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import * as Location from "expo-location";
import { theme } from "@doctor-connect/theme";
import { useAiAssistant } from "@/features/ai/AiAssistantContext";

const EMERGENCY_RED = "#B91C1C";

async function openNearbyHospitals() {
  // We don't have our own hospital directory yet, so hand off to the maps app,
  // centred on the patient when location permission is already granted.
  let url = "https://www.google.com/maps/search/hospital+near+me";
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status === "granted") {
      const pos = await Location.getLastKnownPositionAsync();
      if (pos) url = `https://www.google.com/maps/search/hospital/@${pos.coords.latitude},${pos.coords.longitude},14z`;
    }
  } catch {
    // fall back to "near me"
  }
  Linking.openURL(url).catch(() => undefined);
}

export default function AiEmergencyScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useAiAssistant();

  // Android back button goes Home, not back into the (closed) chat.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      router.replace("/(tabs)");
      return true;
    });
    return () => sub.remove();
  }, []);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + theme.spacing.xxl, paddingBottom: insets.bottom + theme.spacing.xl }]}
    >
      <View style={styles.iconCircle}>
        <Ionicons name="warning" size={48} color={EMERGENCY_RED} />
      </View>
      <Text style={styles.title} accessibilityRole="header">
        {t("emergency_title")}
      </Text>
      <Text style={styles.body}>{t("emergency_body")}</Text>

      <Pressable
        style={({ pressed }) => [styles.callButton, pressed && { opacity: 0.85 }]}
        onPress={() => Linking.openURL("tel:108")}
        accessibilityRole="button"
        accessibilityLabel={t("call_108")}
      >
        <Ionicons name="call" size={28} color={EMERGENCY_RED} />
        <Text style={styles.callText}>{t("call_108")}</Text>
      </Pressable>

      <Pressable style={styles.hospitalButton} onPress={openNearbyHospitals} accessibilityRole="button">
        <Ionicons name="location" size={20} color="#FFFFFF" />
        <Text style={styles.hospitalText}>{t("nearest_hospitals")}</Text>
      </Pressable>

      <Text style={styles.disclaimer}>{t("disclaimer")}</Text>

      <Pressable onPress={() => router.replace("/(tabs)")} style={styles.homeLink} hitSlop={8}>
        <Text style={styles.homeLinkText}>{t("back_home")}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: EMERGENCY_RED },
  content: { flexGrow: 1, paddingHorizontal: theme.spacing.xl, alignItems: "center", gap: theme.spacing.lg },
  iconCircle: {
    width: 96,
    height: 96,
    borderRadius: theme.radii.pill,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: theme.fontSize.xxl, fontWeight: theme.fontWeight.bold as any, color: "#FFFFFF", textAlign: "center" },
  body: { fontSize: theme.fontSize.md, lineHeight: 26, color: "#FFFFFF", textAlign: "center" },
  callButton: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.lg,
    borderRadius: theme.radii.xl,
    backgroundColor: "#FFFFFF",
    marginTop: theme.spacing.md,
  },
  callText: { fontSize: theme.fontSize.xxl, fontWeight: theme.fontWeight.bold as any, color: EMERGENCY_RED },
  hospitalButton: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing.xs,
    paddingVertical: theme.spacing.md,
    borderRadius: theme.radii.xl,
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  hospitalText: { fontSize: theme.fontSize.md, fontWeight: theme.fontWeight.semibold as any, color: "#FFFFFF" },
  disclaimer: { fontSize: theme.fontSize.xs, color: "#FECACA", textAlign: "center", marginTop: theme.spacing.md },
  homeLink: { paddingVertical: theme.spacing.sm },
  homeLinkText: { fontSize: theme.fontSize.sm, color: "#FFFFFF", textDecorationLine: "underline" },
});
