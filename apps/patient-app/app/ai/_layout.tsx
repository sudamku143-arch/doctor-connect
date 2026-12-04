import { Stack } from "expo-router";
import { AiAssistantProvider } from "@/features/ai/AiAssistantContext";

export default function AiAssistantLayout() {
  return (
    <AiAssistantProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="emergency" options={{ gestureEnabled: false, animation: "fade" }} />
      </Stack>
    </AiAssistantProvider>
  );
}
