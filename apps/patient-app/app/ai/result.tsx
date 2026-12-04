import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import * as Location from "expo-location";
import { theme } from "@doctor-connect/theme";
import { ErrorState, SkeletonBlock } from "@doctor-connect/ui-native";
import { specialistName, useAiAssistant } from "@/features/ai/AiAssistantContext";
import { AiDisclaimerBar } from "@/features/ai/AiDisclaimerBar";
import { AiHeader } from "@/features/ai/AiHeader";
import { getAiClinics, type AiClinicOption, type Urgency } from "@/lib/api/ai";
import { formatDateLabel, formatTimeLabel } from "@/lib/format";

const URGENCY_STYLE: Record<Urgency, { bg: string; fg: string; icon: keyof typeof Ionicons.glyphMap }> = {
  emergency: { bg: theme.colors.error[50], fg: theme.colors.error[700], icon: "warning" },
  today: { bg: theme.colors.warning[50], fg: theme.colors.warning[700], icon: "time" },
  routine: { bg: theme.colors.success[50], fg: theme.colors.success[700], icon: "calendar" },
  unknown: { bg: theme.colors.info[50], fg: theme.colors.info[700], icon: "help-circle" },
};

async function currentLocation(): Promise<{ lat: number; lng: number } | null> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") return null;
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null;
  }
}

export default function AiResultScreen() {
  const insets = useSafeAreaInsets();
  const { t, result, languageCode } = useAiAssistant();
  const [clinics, setClinics] = useState<AiClinicOption[] | null>(null);
  const [fallbackToGeneral, setFallbackToGeneral] = useState(false);
  const [clinicsError, setClinicsError] = useState(false);

  useEffect(() => {
    if (!result) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await getAiClinics(result.id, await currentLocation());
        if (cancelled) return;
        setClinics(res.clinics);
        setFallbackToGeneral(res.fallback_to_general);
      } catch {
        if (!cancelled) setClinicsError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [result]);

  if (!result) return <ErrorState title={t("error_generic")} onAction={() => router.replace("/ai")} />;

  const urgency: Urgency = result.urgency ?? "unknown";
  const style = URGENCY_STYLE[urgency];

  return (
    <View style={styles.screen}>
      <AiHeader title={t("result_title")} onBack={() => router.replace("/(tabs)")} />
      <AiDisclaimerBar />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + theme.spacing.xl }]}>
        <View style={[styles.urgencyCard, { backgroundColor: style.bg }]}>
          <Text style={[styles.urgencyLabel, { color: style.fg }]}>{t("urgency_label")}</Text>
          <View style={styles.urgencyRow}>
            <Ionicons name={style.icon} size={22} color={style.fg} />
            <Text style={[styles.urgencyText, { color: style.fg }]}>{t(`urgency_${urgency}`)}</Text>
          </View>
        </View>

        {result.specialist ? (
          <View style={styles.card}>
            <Text style={styles.cardLabel}>{t("recommended_specialist")}</Text>
            <Text style={styles.specialist}>{specialistName(result.specialist, languageCode)}</Text>
            {result.specialist_reason ? <Text style={styles.reason}>{result.specialist_reason}</Text> : null}
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>{t("nearby_clinics")}</Text>
        {fallbackToGeneral ? <Text style={styles.note}>{t("no_clinics")}</Text> : null}

        {clinicsError ? (
          <Text style={styles.note}>{t("error_generic")}</Text>
        ) : clinics === null ? (
          <View style={{ gap: theme.spacing.sm }}>
            <SkeletonBlock height={120} radius={theme.radii.lg} />
            <SkeletonBlock height={120} radius={theme.radii.lg} />
          </View>
        ) : clinics.length === 0 ? (
          <Text style={styles.note}>{t("no_clinics")}</Text>
        ) : (
          clinics.map((option) => <ClinicOptionCard key={option.doctorClinicId} option={option} sessionId={result.id} />)
        )}

        <Pressable style={styles.searchLink} onPress={() => router.push("/(tabs)/search")}>
          <Text style={styles.searchLinkText}>{t("talk_to_doctor")}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function ClinicOptionCard({ option, sessionId }: { option: AiClinicOption; sessionId: string }) {
  const { t } = useAiAssistant();
  return (
    <View style={styles.card}>
      <View style={styles.optionHeader}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{option.doctor.fullName.charAt(0).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.nameRow}>
            <Text style={styles.doctorName} numberOfLines={1}>
              {option.doctor.fullName}
            </Text>
            <Ionicons name="checkmark-circle" size={16} color={theme.colors.success[500]} />
          </View>
          <Text style={styles.meta} numberOfLines={1}>
            {option.doctor.qualification} · Reg. {option.doctor.registrationNumber}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {option.clinic.name}
            {option.distanceKm != null ? ` · ${option.distanceKm} ${t("km_away")}` : ""}
          </Text>
        </View>
      </View>

      <View style={styles.badgeRow}>
        <Badge icon="business-outline" label={t("physical")} />
        {option.video ? <Badge icon="videocam-outline" label={t("video")} /> : null}
        <Text style={styles.fee}>₹{option.consultationFee}</Text>
      </View>

      <View style={styles.optionFooter}>
        <Text style={styles.slot}>
          {option.nextSlot
            ? `${t("next_slot")}: ${formatDateLabel(option.nextSlot.date)}, ${formatTimeLabel(option.nextSlot.startTime)}`
            : t("no_slot")}
        </Text>
        <Pressable
          style={styles.bookButton}
          onPress={() =>
            router.push({
              pathname: "/(booking)/consultation-type",
              params: { doctorClinicId: option.doctorClinicId, aiSessionId: sessionId },
            })
          }
          accessibilityRole="button"
        >
          <Text style={styles.bookText}>{t("book")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Badge({ icon, label }: { icon: keyof typeof Ionicons.glyphMap; label: string }) {
  return (
    <View style={styles.badge}>
      <Ionicons name={icon} size={13} color={theme.colors.primary[700]} />
      <Text style={styles.badgeText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background.subtle },
  content: { padding: theme.spacing.lg, gap: theme.spacing.md },
  urgencyCard: { borderRadius: theme.radii.lg, padding: theme.spacing.md, gap: theme.spacing.xxs },
  urgencyLabel: { fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.semibold as any, textTransform: "uppercase" },
  urgencyRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.xs },
  urgencyText: { flex: 1, fontSize: theme.fontSize.md, fontWeight: theme.fontWeight.bold as any },
  card: {
    backgroundColor: theme.colors.surface.default,
    borderRadius: theme.cardStyle.radius,
    padding: theme.cardStyle.padding,
    borderWidth: 1,
    borderColor: theme.colors.border.subtle,
    gap: theme.spacing.xs,
    ...theme.cardShadow,
  },
  cardLabel: { fontSize: theme.fontSize.xs, color: theme.colors.text.tertiary },
  specialist: { fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold as any, color: theme.colors.primary[700] },
  reason: { fontSize: theme.fontSize.sm, lineHeight: 20, color: theme.colors.text.secondary },
  sectionTitle: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold as any,
    color: theme.colors.text.primary,
    marginTop: theme.spacing.xs,
  },
  note: { fontSize: theme.fontSize.sm, color: theme.colors.text.secondary },
  optionHeader: { flexDirection: "row", gap: theme.spacing.sm, alignItems: "center" },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary[100],
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: theme.fontSize.md, fontWeight: theme.fontWeight.bold as any, color: theme.colors.primary[700] },
  nameRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.xxs },
  doctorName: { flexShrink: 1, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold as any, color: theme.colors.text.primary },
  meta: { fontSize: theme.fontSize.xs, color: theme.colors.text.tertiary },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.xs },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 3,
    paddingHorizontal: theme.spacing.xs,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary[50],
  },
  badgeText: { fontSize: theme.fontSize.xs, color: theme.colors.primary[700] },
  fee: { marginLeft: "auto", fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.bold as any, color: theme.colors.text.primary },
  optionFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border.subtle,
    paddingTop: theme.spacing.xs,
    marginTop: theme.spacing.xxs,
  },
  slot: { flex: 1, fontSize: theme.fontSize.xs, color: theme.colors.success[700] },
  bookButton: {
    paddingVertical: theme.spacing.xs,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary[500],
  },
  bookText: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold as any, color: theme.colors.text.inverse },
  searchLink: { alignItems: "center", paddingVertical: theme.spacing.sm },
  searchLinkText: { fontSize: theme.fontSize.sm, color: theme.colors.text.link, fontWeight: theme.fontWeight.semibold as any },
});
