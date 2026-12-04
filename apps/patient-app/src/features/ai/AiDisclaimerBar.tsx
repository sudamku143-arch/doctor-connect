import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { theme } from "@doctor-connect/theme";
import { useAiAssistant } from "./AiAssistantContext";

/** Fixed disclaimer shown on every AI screen (Telemedicine Practice Guidelines 2020). */
export function AiDisclaimerBar() {
  const { t, demoMode } = useAiAssistant();
  return (
    <View style={styles.bar} accessibilityRole="text">
      <Ionicons name="information-circle" size={16} color={theme.colors.warning[700]} />
      <Text style={styles.text}>
        {t("disclaimer")}
        {demoMode ? "\nDEMO MODE: fixed test questions, not real AI." : ""}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.warning[50],
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: "#F5E3C3",
  },
  text: {
    flex: 1,
    fontSize: theme.fontSize.xs,
    color: theme.colors.warning[700],
    fontWeight: theme.fontWeight.medium as any,
  },
});
