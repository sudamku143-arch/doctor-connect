import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { theme } from "@doctor-connect/theme";
import { getPreVisitSummary, type PreVisitSummary } from "@/lib/api/aiSummary";

const URGENCY_LABEL: Record<string, { label: string; bg: string; fg: string }> = {
  emergency: { label: "Emergency", bg: theme.colors.error[50], fg: theme.colors.error[700] },
  today: { label: "See today", bg: theme.colors.warning[50], fg: theme.colors.warning[700] },
  routine: { label: "Routine", bg: theme.colors.success[50], fg: theme.colors.success[700] },
  unknown: { label: "Unclear", bg: theme.colors.info[50], fg: theme.colors.info[700] },
};

/** Renders nothing unless the patient booked from an AI session and agreed to share it. */
export function PreVisitSummaryCard({ aiSessionId }: { aiSessionId: string | null | undefined }) {
  const [summary, setSummary] = useState<PreVisitSummary | null>(null);

  useEffect(() => {
    if (!aiSessionId) return;
    let cancelled = false;
    getPreVisitSummary(aiSessionId)
      .then((s) => !cancelled && setSummary(s))
      .catch(() => !cancelled && setSummary(null));
    return () => {
      cancelled = true;
    };
  }, [aiSessionId]);

  if (!aiSessionId || !summary) return null;

  const urgency = URGENCY_LABEL[summary.urgency ?? "unknown"] ?? URGENCY_LABEL.unknown!;
  const patientLine = [
    summary.age != null ? `${summary.age} yrs` : null,
    summary.sex,
    summary.pregnancy ? "pregnant" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Ionicons name="sparkles" size={16} color={theme.colors.primary[600]} />
          <Text style={styles.title}>Pre-visit Summary</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: urgency.bg }]}>
          <Text style={[styles.badgeText, { color: urgency.fg }]}>{urgency.label}</Text>
        </View>
      </View>
      <Text style={styles.caption}>From the patient&apos;s AI chat. Patient-reported, not verified - please confirm in consultation.</Text>

      {summary.redFlags.length > 0 ? (
        <View style={styles.redFlags}>
          <Ionicons name="warning" size={16} color={theme.colors.error[700]} />
          <Text style={styles.redFlagsText}>Red flags: {summary.redFlags.map((f) => f.replace(/_/g, " ")).join(", ")}</Text>
        </View>
      ) : null}

      <Field label="Chief complaint" value={summary.chiefComplaint} />
      <Field label="Duration" value={summary.duration} />
      <Field label="Severity" value={summary.severity} />
      {patientLine ? <Field label="Patient" value={patientLine} /> : null}
      <Field label="Other symptoms" value={summary.associatedSymptoms.join(", ")} />
      <Field label="Current medicines" value={summary.currentMedicines.join(", ") || "None reported"} />
      <Field label="Allergies" value={summary.allergies.join(", ") || "None reported"} />

      <Pressable
        style={styles.chatLink}
        onPress={() => router.push(`/ai-chat/${summary.sessionId}`)}
        accessibilityRole="button"
      >
        <Ionicons name="chatbubbles-outline" size={16} color={theme.colors.text.link} />
        <Text style={styles.chatLinkText}>View full chat (read-only)</Text>
      </Pressable>
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface.default,
    borderRadius: theme.cardStyle.radius,
    padding: theme.cardStyle.padding,
    borderWidth: 1,
    borderColor: theme.colors.primary[100],
    gap: theme.spacing.xs,
    ...theme.cardShadow,
  },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.xxs },
  title: { fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold as any, color: theme.colors.text.primary },
  badge: { paddingVertical: 2, paddingHorizontal: theme.spacing.xs, borderRadius: theme.radii.pill },
  badgeText: { fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.semibold as any },
  caption: { fontSize: theme.fontSize.xs, color: theme.colors.text.tertiary },
  redFlags: {
    flexDirection: "row",
    gap: theme.spacing.xxs,
    alignItems: "flex-start",
    backgroundColor: theme.colors.error[50],
    padding: theme.spacing.xs,
    borderRadius: theme.radii.sm,
  },
  redFlagsText: { flex: 1, fontSize: theme.fontSize.sm, color: theme.colors.error[700], fontWeight: theme.fontWeight.medium as any },
  field: { gap: 2 },
  fieldLabel: { fontSize: theme.fontSize.xs, color: theme.colors.text.secondary },
  fieldValue: { fontSize: theme.fontSize.sm, color: theme.colors.text.primary },
  chatLink: { flexDirection: "row", alignItems: "center", gap: theme.spacing.xxs, marginTop: theme.spacing.xxs },
  chatLinkText: { fontSize: theme.fontSize.sm, color: theme.colors.text.link, fontWeight: theme.fontWeight.semibold as any },
});
