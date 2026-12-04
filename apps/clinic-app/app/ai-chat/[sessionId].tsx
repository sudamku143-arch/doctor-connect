import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { theme } from "@doctor-connect/theme";
import { ErrorState, LoadingState } from "@doctor-connect/ui-native";
import { getAiChatTranscript, type AiChatLine } from "@/lib/api/aiSummary";

/** Read-only transcript of the patient's AI chat (only reachable when the patient shared it). */
export default function AiChatTranscriptScreen() {
  const insets = useSafeAreaInsets();
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const [lines, setLines] = useState<AiChatLine[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!sessionId) return;
    getAiChatTranscript(sessionId)
      .then(setLines)
      .catch(() => setError(true));
  }, [sessionId]);

  if (error) return <ErrorState title="Could not load the chat." />;
  if (!lines) return <LoadingState title="Loading chat…" />;

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + theme.spacing.xs }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={theme.colors.text.primary} />
        </Pressable>
        <Text style={styles.title}>Patient&apos;s AI chat</Text>
      </View>
      <Text style={styles.notice}>Read-only. Written by the patient and the AI assistant before the visit - not medical advice.</Text>
      <FlatList
        data={lines}
        keyExtractor={(l) => l.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + theme.spacing.lg }]}
        ListEmptyComponent={<Text style={styles.notice}>No messages.</Text>}
        renderItem={({ item }) =>
          item.role === "system" ? (
            <Text style={styles.system}>{item.content}</Text>
          ) : (
            <View style={[styles.bubble, item.role === "patient" ? styles.patient : styles.ai]}>
              <Text style={styles.role}>{item.role === "patient" ? "Patient" : "AI assistant"}</Text>
              <Text style={styles.content}>{item.content}</Text>
            </View>
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background.subtle },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    paddingBottom: theme.spacing.sm,
    backgroundColor: theme.colors.surface.default,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border.subtle,
  },
  title: { fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold as any, color: theme.colors.text.primary },
  notice: { fontSize: theme.fontSize.xs, color: theme.colors.text.tertiary, padding: theme.spacing.md, paddingBottom: 0 },
  list: { padding: theme.spacing.md, gap: theme.spacing.sm },
  bubble: { maxWidth: "88%", padding: theme.spacing.sm, borderRadius: theme.radii.md, gap: 2 },
  patient: { alignSelf: "flex-end", backgroundColor: theme.colors.primary[50] },
  ai: { alignSelf: "flex-start", backgroundColor: theme.colors.surface.default, borderWidth: 1, borderColor: theme.colors.border.subtle },
  role: { fontSize: theme.fontSize.xs, color: theme.colors.text.tertiary },
  content: { fontSize: theme.fontSize.sm, lineHeight: 20, color: theme.colors.text.primary },
  system: { alignSelf: "center", fontSize: theme.fontSize.xs, color: theme.colors.error[700], fontWeight: theme.fontWeight.semibold as any },
});
