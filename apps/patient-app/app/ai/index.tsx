import { useCallback, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { theme } from "@doctor-connect/theme";
import { ErrorState, LoadingState, PrimaryButton } from "@doctor-connect/ui-native";
import type { FamilyMember } from "@doctor-connect/types";
import { useAiAssistant } from "@/features/ai/AiAssistantContext";
import { AiDisclaimerBar } from "@/features/ai/AiDisclaimerBar";
import { AiHeader } from "@/features/ai/AiHeader";
import { startChat } from "@/features/ai/startChat";
import { deleteMyAiData, hasAiChatConsent, withdrawAiChatConsent } from "@/lib/api/ai";
import { listFamilyMembers } from "@/lib/api/familyMembers";

export default function AiStartScreen() {
  const insets = useSafeAreaInsets();
  const ai = useAiAssistant();
  const { languages, languagesLoading, languagesError, languageCode, setLanguageCode, t, familyMemberId, setFamilyMemberId } = ai;
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [hasConsent, setHasConsent] = useState(false);
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      listFamilyMembers()
        .then(setMembers)
        .catch(() => setMembers([]));
      hasAiChatConsent()
        .then(setHasConsent)
        .catch(() => setHasConsent(false));
    }, []),
  );

  if (languagesLoading) return <LoadingState title="Loading..." />;
  if (languagesError) return <ErrorState title={t("error_generic")} onAction={ai.reloadLanguages} />;

  async function handleStart() {
    if (!languageCode) return;
    setMessage(null);
    setStarting(true);
    const outcome = await startChat(languageCode, familyMemberId);
    setStarting(false);
    if (outcome.kind === "started") {
      ai.beginSession(outcome.sessionId, outcome.messages, outcome.maxTurns);
      router.push("/ai/chat");
    } else if (outcome.kind === "needs_consent") {
      router.push("/ai/consent");
    } else if (outcome.kind === "limit_reached") {
      setMessage(t("limit_reached"));
    } else {
      setMessage(t("error_generic"));
    }
  }

  function confirmWithdraw() {
    Alert.alert(t("withdraw_consent"), "", [
      { text: "Cancel", style: "cancel" },
      {
        text: "OK",
        style: "destructive",
        onPress: () =>
          withdrawAiChatConsent()
            .then(() => setHasConsent(false))
            .catch(() => setMessage(t("error_generic"))),
      },
    ]);
  }

  function confirmDelete() {
    Alert.alert(t("delete_ai_data"), "", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => deleteMyAiData().catch(() => setMessage(t("error_generic"))),
      },
    ]);
  }

  return (
    <View style={styles.screen}>
      <AiHeader title={t("home_card_title")} />
      <AiDisclaimerBar />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + theme.spacing.xl }]}>
        <Text style={styles.sectionTitle}>{t("choose_language")}</Text>
        <View style={styles.languageGrid}>
          {languages.map((lang) => {
            const selected = lang.code === languageCode;
            return (
              <Pressable
                key={lang.code}
                style={[styles.languageCard, selected && styles.languageCardSelected]}
                onPress={() => setLanguageCode(lang.code)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
              >
                <Text style={[styles.languageNative, selected && styles.languageNativeSelected]}>{lang.native_label}</Text>
                <Text style={styles.languageLabel}>{lang.label}</Text>
                {selected ? (
                  <Ionicons name="checkmark-circle" size={18} color={theme.colors.primary[500]} style={styles.languageCheck} />
                ) : null}
              </Pressable>
            );
          })}
        </View>

        {languageCode ? (
          <>
            <Text style={styles.sectionTitle}>{t("for_whom")}</Text>
            <View style={styles.chipRow}>
              <Chip label={t("self")} selected={familyMemberId === null} onPress={() => setFamilyMemberId(null)} />
              {members.map((m) => (
                <Chip
                  key={m.id}
                  label={`${m.name} (${m.relation})`}
                  selected={familyMemberId === m.id}
                  onPress={() => setFamilyMemberId(m.id)}
                />
              ))}
              <Pressable style={styles.addChip} onPress={() => router.push("/profile/family-members")}>
                <Ionicons name="add" size={16} color={theme.colors.primary[600]} />
                <Text style={styles.addChipText}>{t("add_family_hint")}</Text>
              </Pressable>
            </View>

            {message ? <Text style={styles.message}>{message}</Text> : null}

            <PrimaryButton label={t("home_card_title")} onPress={handleStart} loading={starting} />
            <Pressable style={styles.secondaryLink} onPress={() => router.push("/(tabs)/search")}>
              <Text style={styles.secondaryLinkText}>{t("talk_to_doctor")}</Text>
            </Pressable>
          </>
        ) : null}

        {hasConsent ? (
          <View style={styles.dataControls}>
            <Pressable onPress={confirmWithdraw} hitSlop={6}>
              <Text style={styles.dataLink}>{t("withdraw_consent")}</Text>
            </Pressable>
            <Pressable onPress={confirmDelete} hitSlop={6}>
              <Text style={[styles.dataLink, styles.dataLinkDanger]}>{t("delete_ai_data")}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      style={[styles.chip, selected && styles.chipSelected]}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background.subtle },
  content: { padding: theme.spacing.lg, gap: theme.spacing.md },
  sectionTitle: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold as any,
    color: theme.colors.text.primary,
    marginTop: theme.spacing.xs,
  },
  languageGrid: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
  languageCard: {
    width: "47%",
    flexGrow: 1,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.lg,
    borderWidth: 1.5,
    borderColor: theme.colors.border.default,
    backgroundColor: theme.colors.surface.default,
    gap: theme.spacing.xxs,
  },
  languageCardSelected: { borderColor: theme.colors.primary[500], backgroundColor: theme.colors.primary[50] },
  languageNative: { fontSize: theme.fontSize.lg, fontWeight: theme.fontWeight.bold as any, color: theme.colors.text.primary },
  languageNativeSelected: { color: theme.colors.primary[700] },
  languageLabel: { fontSize: theme.fontSize.xs, color: theme.colors.text.tertiary },
  languageCheck: { position: "absolute", top: theme.spacing.xs, right: theme.spacing.xs },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs },
  chip: {
    paddingVertical: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.pill,
    borderWidth: 1,
    borderColor: theme.colors.border.default,
    backgroundColor: theme.colors.surface.default,
    maxWidth: "100%",
  },
  chipSelected: { backgroundColor: theme.colors.primary[500], borderColor: theme.colors.primary[500] },
  chipText: { fontSize: theme.fontSize.sm, color: theme.colors.text.secondary },
  chipTextSelected: { color: theme.colors.text.inverse, fontWeight: theme.fontWeight.semibold as any },
  addChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.xxs,
    paddingVertical: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.pill,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: theme.colors.primary[300],
  },
  addChipText: { fontSize: theme.fontSize.sm, color: theme.colors.primary[600] },
  message: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.error[700],
    backgroundColor: theme.colors.error[50],
    padding: theme.spacing.sm,
    borderRadius: theme.radii.md,
  },
  secondaryLink: { alignItems: "center", paddingVertical: theme.spacing.xs },
  secondaryLinkText: { fontSize: theme.fontSize.sm, color: theme.colors.text.link, fontWeight: theme.fontWeight.semibold as any },
  dataControls: {
    marginTop: theme.spacing.xl,
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border.subtle,
    gap: theme.spacing.sm,
    alignItems: "center",
  },
  dataLink: { fontSize: theme.fontSize.xs, color: theme.colors.text.tertiary, textDecorationLine: "underline" },
  dataLinkDanger: { color: theme.colors.error[700] },
});
