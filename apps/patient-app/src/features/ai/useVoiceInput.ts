import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from "expo-audio";
import { transcribeAudio } from "@/lib/api/ai";

// Speech-to-text works best at 16 kHz mono; this also keeps a 60 s clip
// around 250 KB, which matters on slow rural mobile data.
const VOICE_PRESET: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
};

export type VoiceInputState = "idle" | "recording" | "transcribing";
export type VoiceInputError = "permission" | "failed" | null;

/**
 * Record the patient's voice, send it to the backend, and hand back the
 * transcript. The transcript is NOT sent to the assistant here: the chat
 * screen puts it in the text box so the patient can check it first.
 */
export function useVoiceInput(options: { sessionId: string | null; maxSeconds: number; onTranscript: (text: string) => void }) {
  const { sessionId, maxSeconds, onTranscript } = options;
  const recorder = useAudioRecorder(VOICE_PRESET);
  const recorderState = useAudioRecorderState(recorder, 250);
  const [state, setState] = useState<VoiceInputState>("idle");
  const [error, setError] = useState<VoiceInputError>(null);
  const startedAt = useRef(0);
  const busy = useRef(false);

  const reset = useCallback(async () => {
    // Back to playback mode, otherwise iOS plays replies through the earpiece.
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
  }, []);

  const start = useCallback(async () => {
    if (busy.current || state !== "idle") return;
    busy.current = true;
    setError(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setError("permission");
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAt.current = Date.now();
      setState("recording");
    } catch {
      setError("failed");
      await reset();
    } finally {
      busy.current = false;
    }
  }, [recorder, reset, state]);

  const cancel = useCallback(async () => {
    if (state !== "recording") return;
    await recorder.stop().catch(() => undefined);
    await reset();
    setState("idle");
  }, [recorder, reset, state]);

  const stop = useCallback(async () => {
    if (busy.current || state !== "recording" || !sessionId) return;
    busy.current = true;
    const durationMs = Date.now() - startedAt.current;
    setState("transcribing");
    try {
      await recorder.stop();
      await reset();
      const uri = recorder.uri;
      if (!uri || durationMs < 600) throw new Error("too short");
      const base64 = await readBase64(uri);
      const mimeType = Platform.OS === "web" ? "audio/webm" : "audio/mp4";
      const result = await transcribeAudio(sessionId, base64, mimeType, durationMs);
      onTranscript(result.text);
      if (Platform.OS !== "web") FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    } catch {
      setError("failed");
    } finally {
      setState("idle");
      busy.current = false;
    }
  }, [onTranscript, recorder, reset, sessionId, state]);

  // Hard stop at the server's limit.
  const elapsedMs = state === "recording" ? recorderState.durationMillis : 0;
  useEffect(() => {
    if (state === "recording" && elapsedMs >= maxSeconds * 1000) void stop();
  }, [elapsedMs, maxSeconds, state, stop]);

  // Never leave the mic on if the screen closes mid-recording.
  useEffect(
    () => () => {
      recorder.stop().catch(() => undefined);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return { state, error, clearError: () => setError(null), elapsedMs, start, stop, cancel };
}

async function readBase64(uri: string): Promise<string> {
  if (Platform.OS !== "web") return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
