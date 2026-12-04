import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { theme } from "@doctor-connect/theme";

export function AiHeader({ title, right, onBack }: { title: string; right?: ReactNode; onBack?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + theme.spacing.xs }]}>
      <Pressable
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/(tabs)")))}
        hitSlop={8}
        style={styles.back}
        accessibilityRole="button"
        accessibilityLabel="Back"
      >
        <Ionicons name="arrow-back" size={22} color={theme.colors.text.primary} />
      </Pressable>
      <View style={styles.titleRow}>
        <View style={styles.aiBadge}>
          <Ionicons name="sparkles" size={14} color={theme.colors.text.inverse} />
        </View>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={styles.right}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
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
  back: { padding: theme.spacing.xxs },
  titleRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: theme.spacing.xs },
  aiBadge: {
    width: 26,
    height: 26,
    borderRadius: theme.radii.pill,
    backgroundColor: theme.colors.primary[500],
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    flexShrink: 1,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold as any,
    color: theme.colors.text.primary,
  },
  right: { minWidth: 24, alignItems: "flex-end" },
});
