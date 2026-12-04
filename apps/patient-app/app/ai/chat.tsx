import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { theme } from "@doctor-connect/theme";
import { ErrorState, PrimaryButton } from "@doctor-connect/ui-native";
import { useAiAssistant } from "@/features/ai/AiAssistantContext";
import { AiDisclaimerBar } from "@/features/ai/AiDisclaimerBar";
import { AiHeader } from "@/features/ai/AiHeader";
import { AiApiError, completeAiSession, sendAiMessage, type AiChatMessage } from "@/lib/api/ai";

interface UiMessage extends AiChatMessage {
  key: string;
}

let keySeq = 0;
const withKey = (m: AiChatMessage): UiMessage => ({ ...m, key: `m${keySeq++}` });

export default function AiChatScreen() {
  const insets = useSafeAreaInsets();
  const ai = useAiAssistant();
  const { t, sessionId } = ai;
  const [messages, setMessages] = useState<UiMessage[]>(() => ai.initialMessages.map(withKey));
  const [input, setInput] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [ready, setReady] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [turnsLeft, setTurnsLeft] = useState(ai.maxTurns);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<FlatList<UiMessage>>(null);

  useEffect(() => {
    const id = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(id);
  }, [messages.length, waiting]);

  if (!sessionId) return <ErrorState title={t("error_generic")} onAction={() => router.replace("/ai")} />;

  function goEmergency(flags: string[]) {
    ai.setEmergencyFlags(flags);
    router.replace("/ai/emergency");
  }

  async function handleSend() {
    const text = input.trim();
    if (!text || waiting || !sessionId) return;
    setInput("");
    setError(null);
    setMessages((prev) => [...prev, withKey({ role: "patient", content: text })]);
    setWaiting(true);
    try {
      const res = await sendAiMessage(sessionId, text);
      if (res.status === "emergency") {
        goEmergency(res.red_flags);
        return;
      }
      setMessages((prev) => [...prev, withKey(res.message)]);
      setTurnsLeft(res.turns_left);
      if (res.ready_for_triage) setReady(true);
    } catch (err) {
      if (err instanceof AiApiError && err.code === "TURN_LIMIT") setReady(true);
      else setError(t("error_generic"));
    } finally {
      setWaiting(false);
    }
  }

  async function handleSeeResult() {
    if (!sessionId) return;
    setFinishing(true);
    setError(null);
    try {
      const result = await completeAiSession(sessionId);
      if (result.status === "emergency") {
        goEmergency(result.red_flags);
        return;
      }
      ai.setResult(result);
      router.replace("/ai/result");
    } catch {
      setError(t("error_generic"));
    } finally {
      setFinishing(false);
    }
  }

  const hasPatientMessage = messages.some((m) => m.role === "patient");

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <AiHeader
        title={t("home_card_title")}
        right={<Text style={styles.turns}>{`${turnsLeft} ${t("turns_left")}`}</Text>}
      />
      <AiDisclaimerBar />

      <Pressable style={styles.doctorNow} onPress={() => router.push("/(tabs)/search")} accessibilityRole="button">
        <Ionicons name="medkit" size={16} color={theme.colors.primary[700]} />
        <Text style={styles.doctorNowText}>{t("talk_to_doctor")}</Text>
        <Ionicons name="chevron-forward" size={16} color={theme.colors.primary[700]} />
      </Pressable>

      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(m) => m.key}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <Bubble message={item} />}
        ListFooterComponent={
          waiting ? (
            <View style={[styles.bubble, styles.aiBubble, styles.typing]}>
              <ActivityIndicator size="small" color={theme.colors.primary[500]} />
              <Text style={styles.typingText}>{t("typing")}</Text>
            </View>
          ) : null
        }
      />

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing.xs }]}>
        {(ready || (hasPatientMessage && turnsLeft <= 0)) && (
          <PrimaryButton label={t("see_result")} onPress={handleSeeResult} loading={finishing} />
        )}
        {!ready ? (
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={input}
              onChangeText={setInput}
              placeholder={t("input_placeholder")}
              placeholderTextColor={theme.colors.text.disabled}
              multiline
              maxLength={1000}
              editable={!waiting && !finishing}
            />
            <Pressable
              style={[styles.send, (!input.trim() || waiting) && styles.sendDisabled]}
              onPress={handleSend}
              disabled={!input.trim() || waiting}
              accessibilityRole="button"
              accessibilityLabel="Send"
            >
              <Ionicons name="send" size={18} color={theme.colors.text.inverse} />
            </Pressable>
          </View>
        ) : null}
        {!ready && hasPatientMessage ? (
          <Pressable onPress={handleSeeResult} disabled={finishing || waiting} style={styles.finishEarly} hitSlop={6}>
            <Text style={styles.finishEarlyText}>{t("see_result")}</Text>
          </Pressable>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

function Bubble({ message }: { message: UiMessage }) {
  if (message.role === "system") return null;
  const isPatient = message.role === "patient";
  return (
    <View style={[styles.bubble, isPatient ? styles.patientBubble : styles.aiBubble]}>
      <Text style={[styles.bubbleText, isPatient && styles.patientBubbleText]}>{message.content}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background.subtle },
  turns: { fontSize: theme.fontSize.xs, color: theme.colors.text.tertiary },
  doctorNow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing.xxs,
    paddingVertical: theme.spacing.xs,
    backgroundColor: theme.colors.primary[50],
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.primary[100],
  },
  doctorNowText: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold as any, color: theme.colors.primary[700] },
  list: { padding: theme.spacing.md, gap: theme.spacing.sm },
  bubble: { maxWidth: "85%", paddingVertical: theme.spacing.sm, paddingHorizontal: theme.spacing.md, borderRadius: theme.radii.lg },
  aiBubble: {
    alignSelf: "flex-start",
    backgroundColor: theme.colors.surface.default,
    borderWidth: 1,
    borderColor: theme.colors.border.subtle,
    borderBottomLeftRadius: theme.radii.sm / 2,
  },
  patientBubble: {
    alignSelf: "flex-end",
    backgroundColor: theme.colors.primary[500],
    borderBottomRightRadius: theme.radii.sm / 2,
  },
  bubbleText: { fontSize: theme.fontSize.base, lineHeight: 22, color: theme.colors.text.primary },
  patientBubbleText: { color: theme.colors.text.inverse },
  typing: { flexDirection: "row", alignItems: "center", gap: theme.spacing.xs, marginTop: theme.spacing.sm },
  typingText: { fontSize: theme.fontSize.sm, color: theme.colors.text.tertiary },
  error: { textAlign: "center", fontSize: theme.fontSize.sm, color: theme.colors.error[700], paddingHorizontal: theme.spacing.md },
  footer: {
    paddingHorizontal: theme.spacing.md,
    paddingTop: theme.spacing.xs,
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.surface.default,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border.subtle,
  },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: theme.spacing.xs },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radii.xl,
    backgroundColor: theme.colors.neutral[100],
    fontSize: theme.fontSize.base,
    color: theme.colors.text.primary,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary[500],
    alignItems: "center",
    justifyContent: "center",
  },
  sendDisabled: { backgroundColor: theme.colors.neutral[300] },
  finishEarly: { alignSelf: "center", paddingVertical: theme.spacing.xxs },
  finishEarlyText: { fontSize: theme.fontSize.xs, color: theme.colors.text.link, textDecorationLine: "underline" },
});
