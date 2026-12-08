import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { theme } from "@doctor-connect/theme";
import { ErrorState, PrimaryButton } from "@doctor-connect/ui-native";
import { useAiAssistant } from "@/features/ai/AiAssistantContext";
import { AiDisclaimerBar } from "@/features/ai/AiDisclaimerBar";
import { AiHeader } from "@/features/ai/AiHeader";
import { useSpeaker } from "@/features/ai/useSpeaker";
import { useVoiceInput } from "@/features/ai/useVoiceInput";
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

  // ---- voice ----
  const language = ai.languages.find((l) => l.code === ai.languageCode);
  const micAvailable = ai.voice.enabled && Platform.OS !== "web" && language?.voice.stt !== false;
  const [voiceDraft, setVoiceDraft] = useState(false); // input text came from the mic
  const speaker = useSpeaker({
    sessionId,
    languageCode: ai.languageCode,
    serverVoice: ai.voice.enabled && ai.voice.tts === "server" && language?.voice.tts !== false,
  });
  const onTranscript = useCallback((text: string) => {
    setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    setVoiceDraft(true);
  }, []);
  const voice = useVoiceInput({ sessionId, maxSeconds: ai.voice.maxSeconds, onTranscript });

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
    // Someone who speaks probably prefers to listen: read the reply aloud.
    const readAloud = voiceDraft;
    setVoiceDraft(false);
    speaker.stop();
    setMessages((prev) => [...prev, withKey({ role: "patient", content: text })]);
    setWaiting(true);
    try {
      const res = await sendAiMessage(sessionId, text);
      if (res.status === "emergency") {
        goEmergency(res.red_flags);
        return;
      }
      const reply = withKey(res.message);
      setMessages((prev) => [...prev, reply]);
      if (readAloud) void speaker.speak(reply.key, reply.content);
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
    speaker.stop();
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
  const recording = voice.state === "recording";
  const transcribing = voice.state === "transcribing";
  const showMic = micAvailable && !input.trim() && !waiting;
  const voiceNotice = voice.error === "permission" ? t("voice_permission") : voice.error === "failed" ? t("voice_error") : speaker.problem === "no_voice" ? t("voice_no_voice") : null;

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
        renderItem={({ item }) => (
          <Bubble
            message={item}
            listenLabel={t("voice_listen")}
            stopLabel={t("voice_stop")}
            speaking={speaker.speakingKey === item.key}
            loading={speaker.loadingKey === item.key}
            onListen={() => (speaker.speakingKey === item.key ? speaker.stop() : void speaker.speak(item.key, item.content))}
          />
        )}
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
      {voiceNotice ? (
        <Pressable
          onPress={() => {
            voice.clearError();
            speaker.clearProblem();
          }}
        >
          <Text style={styles.voiceNotice}>{voiceNotice}</Text>
        </Pressable>
      ) : null}

      <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing.xs }]}>
        {(ready || (hasPatientMessage && turnsLeft <= 0)) && (
          <PrimaryButton label={t("see_result")} onPress={handleSeeResult} loading={finishing} />
        )}
        {!ready && voiceDraft && input.trim() ? <Text style={styles.voiceHint}>{t("voice_check_text")}</Text> : null}
        {!ready && (recording || transcribing) ? (
          <View style={styles.recordRow}>
            {recording ? (
              <Pressable style={styles.recordCancel} onPress={voice.cancel} accessibilityRole="button" accessibilityLabel="Cancel recording" hitSlop={8}>
                <Ionicons name="close" size={20} color={theme.colors.text.secondary} />
              </Pressable>
            ) : null}
            <View style={styles.recordInfo}>
              {recording ? <View style={styles.recordDot} /> : <ActivityIndicator size="small" color={theme.colors.primary[500]} />}
              <Text style={styles.recordText} numberOfLines={1}>
                {recording ? t("voice_listening") : t("voice_transcribing")}
              </Text>
              {recording ? <Text style={styles.recordTimer}>{formatSeconds(voice.elapsedMs, ai.voice.maxSeconds)}</Text> : null}
            </View>
            {recording ? (
              <Pressable style={styles.recordStop} onPress={voice.stop} accessibilityRole="button" accessibilityLabel={t("voice_stop")}>
                <Ionicons name="checkmark" size={22} color={theme.colors.text.inverse} />
              </Pressable>
            ) : null}
          </View>
        ) : !ready ? (
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={input}
              onChangeText={(value) => {
                setInput(value);
                if (!value.trim()) setVoiceDraft(false);
              }}
              placeholder={micAvailable ? t("voice_tap_to_speak") : t("input_placeholder")}
              placeholderTextColor={theme.colors.text.disabled}
              multiline
              maxLength={1000}
              editable={!waiting && !finishing}
            />
            {showMic ? (
              <Pressable
                style={[styles.send, styles.mic]}
                onPress={() => {
                  speaker.stop();
                  void voice.start();
                }}
                disabled={finishing}
                accessibilityRole="button"
                accessibilityLabel={t("voice_tap_to_speak")}
              >
                <Ionicons name="mic" size={22} color={theme.colors.text.inverse} />
              </Pressable>
            ) : (
              <Pressable
                style={[styles.send, (!input.trim() || waiting) && styles.sendDisabled]}
                onPress={handleSend}
                disabled={!input.trim() || waiting}
                accessibilityRole="button"
                accessibilityLabel="Send"
              >
                <Ionicons name="send" size={18} color={theme.colors.text.inverse} />
              </Pressable>
            )}
          </View>
        ) : null}
        {!ready && micAvailable && ai.voice.demo && !recording && !transcribing ? (
          <Text style={styles.voiceDemo}>{t("voice_demo_note")}</Text>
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

function formatSeconds(ms: number, maxSeconds: number): string {
  const clock = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  return `${clock(Math.floor(ms / 1000))} / ${clock(maxSeconds)}`;
}

function Bubble(props: {
  message: UiMessage;
  listenLabel: string;
  stopLabel: string;
  speaking: boolean;
  loading: boolean;
  onListen: () => void;
}) {
  const { message, speaking, loading } = props;
  if (message.role === "system") return null;
  const isPatient = message.role === "patient";
  return (
    <View style={[styles.bubble, isPatient ? styles.patientBubble : styles.aiBubble]}>
      <Text style={[styles.bubbleText, isPatient && styles.patientBubbleText]}>{message.content}</Text>
      {!isPatient ? (
        <Pressable
          style={[styles.listen, speaking && styles.listenActive]}
          onPress={props.onListen}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel={speaking ? props.stopLabel : props.listenLabel}
          hitSlop={6}
        >
          {loading ? (
            <ActivityIndicator size="small" color={theme.colors.primary[600]} />
          ) : (
            <Ionicons name={speaking ? "stop-circle" : "volume-high"} size={16} color={theme.colors.primary[600]} />
          )}
          <Text style={styles.listenText}>{speaking ? props.stopLabel : props.listenLabel}</Text>
        </Pressable>
      ) : null}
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
  mic: { backgroundColor: theme.colors.primary[600] },
  listen: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    marginTop: theme.spacing.xs,
    paddingVertical: 4,
    paddingHorizontal: theme.spacing.sm,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary[50],
  },
  listenActive: { backgroundColor: theme.colors.primary[100] },
  listenText: { fontSize: theme.fontSize.xs, fontWeight: theme.fontWeight.semibold as any, color: theme.colors.primary[700] },
  recordRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.xs,
    minHeight: 48,
  },
  recordCancel: {
    width: 40,
    height: 40,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.neutral[100],
    alignItems: "center",
    justifyContent: "center",
  },
  recordInfo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.xs,
    minHeight: 44,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.xl,
    backgroundColor: theme.colors.error[50],
  },
  recordDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.error[500] },
  recordText: { flex: 1, fontSize: theme.fontSize.sm, color: theme.colors.text.primary },
  recordTimer: { fontSize: theme.fontSize.xs, color: theme.colors.text.secondary, fontVariant: ["tabular-nums"] },
  recordStop: {
    width: 48,
    height: 48,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.error[500],
    alignItems: "center",
    justifyContent: "center",
  },
  voiceHint: { fontSize: theme.fontSize.xs, color: theme.colors.primary[700], paddingHorizontal: theme.spacing.xs },
  voiceDemo: { textAlign: "center", fontSize: theme.fontSize.xs, color: theme.colors.text.tertiary },
  voiceNotice: {
    textAlign: "center",
    fontSize: theme.fontSize.sm,
    color: theme.colors.warning[700],
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xxs,
  },
  finishEarly: { alignSelf: "center", paddingVertical: theme.spacing.xxs },
  finishEarlyText: { fontSize: theme.fontSize.xs, color: theme.colors.text.link, textDecorationLine: "underline" },
});
