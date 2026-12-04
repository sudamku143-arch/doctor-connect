import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { theme } from "@doctor-connect/theme";
import { PrimaryButton, SecondaryButton } from "@doctor-connect/ui-native";
import { useAiAssistant } from "@/features/ai/AiAssistantContext";
import { AiDisclaimerBar } from "@/features/ai/AiDisclaimerBar";
import { AiHeader } from "@/features/ai/AiHeader";
import { startChat } from "@/features/ai/startChat";
import { grantAiChatConsent } from "@/lib/api/ai";

// Separate, explicit consent for AI chat (DPDP Act 2023 / Rules 2025).
// Nothing is pre-ticked; declining just goes back.
export default function AiConsentScreen() {
  const insets = useSafeAreaInsets();
  const ai = useAiAssistant();
  const { t, tList } = ai;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAgree() {
    if (!ai.languageCode) {
      router.back();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await grantAiChatConsent();
    } catch {
      setBusy(false);
      setError(t("error_generic"));
      return;
    }
    const outcome = await startChat(ai.languageCode, ai.familyMemberId);
    setBusy(false);
    if (outcome.kind === "started") {
      ai.beginSession(outcome.sessionId, outcome.messages, outcome.maxTurns);
      router.replace("/ai/chat");
    } else {
      setError(outcome.kind === "limit_reached" ? t("limit_reached") : t("error_generic"));
    }
  }

  return (
    <View style={styles.screen}>
      <AiHeader title={t("consent_title")} />
      <AiDisclaimerBar />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + theme.spacing.xl }]}>
        <View style={styles.iconCircle}>
          <Ionicons name="shield-checkmark" size={32} color={theme.colors.primary[600]} />
        </View>
        <Text style={styles.title}>{t("consent_title")}</Text>

        <View style={styles.card}>
          {tList("consent_points").map((point, i) => (
            <View key={i} style={styles.pointRow}>
              <Ionicons name="checkmark-circle-outline" size={20} color={theme.colors.success[500]} />
              <Text style={styles.pointText}>{point}</Text>
            </View>
          ))}
        </View>

        <Pressable onPress={() => router.push("/legal/privacy")} hitSlop={6} style={styles.privacyLink}>
          <Ionicons name="document-text-outline" size={16} color={theme.colors.text.link} />
          <Text style={styles.privacyLinkText}>{t("privacy_link")}</Text>
        </Pressable>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <PrimaryButton label={t("consent_agree")} onPress={handleAgree} loading={busy} />
        <SecondaryButton label={t("consent_decline")} onPress={() => router.back()} disabled={busy} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background.subtle },
  content: { padding: theme.spacing.lg, gap: theme.spacing.md },
  iconCircle: {
    alignSelf: "center",
    width: 64,
    height: 64,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary[50],
    alignItems: "center",
    justifyContent: "center",
    marginTop: theme.spacing.sm,
  },
  title: {
    textAlign: "center",
    fontSize: theme.fontSize.xl,
    fontWeight: theme.fontWeight.bold as any,
    color: theme.colors.text.primary,
  },
  card: {
    backgroundColor: theme.colors.surface.default,
    borderRadius: theme.cardStyle.radius,
    padding: theme.cardStyle.padding,
    borderWidth: 1,
    borderColor: theme.colors.border.subtle,
    gap: theme.spacing.md,
    ...theme.cardShadow,
  },
  pointRow: { flexDirection: "row", gap: theme.spacing.sm, alignItems: "flex-start" },
  pointText: { flex: 1, fontSize: theme.fontSize.sm, lineHeight: 20, color: theme.colors.text.secondary },
  privacyLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: theme.spacing.xxs },
  privacyLinkText: { fontSize: theme.fontSize.sm, color: theme.colors.text.link, textDecorationLine: "underline" },
  error: { fontSize: theme.fontSize.sm, color: theme.colors.error[700], textAlign: "center" },
});
