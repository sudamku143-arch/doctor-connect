import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Speech from "expo-speech";
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { speakText } from "@/lib/api/ai";

// The phone's own voice, used when the server has no voice (demo / no Sarvam
// key) or the server voice fails. Hinglish is Roman script, which Indian
// English voices read far better than Hindi ones.
const DEVICE_LANGUAGE: Record<string, string> = { or: "or-IN", hi: "hi-IN", hinglish: "en-IN", en: "en-IN" };

export type SpeakerProblem = "no_voice" | null;

/**
 * Reads assistant replies aloud. Uses Sarvam (natural Odia/Hindi voices) via
 * the backend when available, else the phone's built-in text-to-speech.
 * Only one reply plays at a time; `speakingKey` says which one.
 */
export function useSpeaker(options: { sessionId: string | null; languageCode: string | null; serverVoice: boolean }) {
  const { sessionId, languageCode, serverVoice } = options;
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [problem, setProblem] = useState<SpeakerProblem>(null);
  const player = useRef<AudioPlayer | null>(null);
  const fileUri = useRef<string | null>(null);
  const request = useRef(0);
  const deviceVoices = useRef<Promise<string[]> | null>(null);

  const releasePlayer = useCallback(() => {
    player.current?.remove();
    player.current = null;
    if (fileUri.current) FileSystem.deleteAsync(fileUri.current, { idempotent: true }).catch(() => undefined);
    fileUri.current = null;
  }, []);

  const stop = useCallback(() => {
    request.current++;
    releasePlayer();
    Speech.stop().catch(() => undefined);
    setSpeakingKey(null);
    setLoadingKey(null);
  }, [releasePlayer]);

  useEffect(() => stop, [stop]);

  const speakOnDevice = useCallback(
    async (key: string, text: string, id: number) => {
      const language = DEVICE_LANGUAGE[languageCode ?? "en"] ?? "en-IN";
      deviceVoices.current ??= Speech.getAvailableVoicesAsync()
        .then((voices) => voices.map((v) => v.language.replace("_", "-").toLowerCase()))
        .catch(() => []);
      const voices = await deviceVoices.current;
      if (id !== request.current) return;
      const prefix = language.split("-")[0]!.toLowerCase();
      // An empty list means the phone didn't tell us; just try.
      if (voices.length > 0 && !voices.some((v) => v.startsWith(prefix))) {
        setProblem("no_voice");
        setSpeakingKey(null);
        return;
      }
      setSpeakingKey(key);
      Speech.speak(text, {
        language,
        rate: 0.95,
        onDone: () => {
          if (id === request.current) setSpeakingKey(null);
        },
        onStopped: () => {
          if (id === request.current) setSpeakingKey(null);
        },
        onError: () => {
          if (id !== request.current) return;
          setSpeakingKey(null);
          setProblem("no_voice");
        },
      });
    },
    [languageCode],
  );

  const speak = useCallback(
    async (key: string, text: string) => {
      stop();
      const id = request.current;
      setProblem(null);

      if (serverVoice && sessionId && Platform.OS !== "web") {
        setLoadingKey(key);
        try {
          const res = await speakText(sessionId, text);
          if (id !== request.current) return;
          if (res.audio_base64) {
            const uri = `${FileSystem.cacheDirectory}ai-reply-${Date.now()}.mp3`;
            await FileSystem.writeAsStringAsync(uri, res.audio_base64, { encoding: FileSystem.EncodingType.Base64 });
            if (id !== request.current) return;
            await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
            fileUri.current = uri;
            const p = createAudioPlayer({ uri });
            player.current = p;
            p.addListener("playbackStatusUpdate", (status) => {
              if (status.didJustFinish && id === request.current) {
                releasePlayer();
                setSpeakingKey(null);
              }
            });
            setLoadingKey(null);
            setSpeakingKey(key);
            p.play();
            return;
          }
        } catch {
          // fall through to the phone's voice
        }
        if (id !== request.current) return;
        setLoadingKey(null);
      }
      await speakOnDevice(key, text, id);
    },
    [releasePlayer, serverVoice, sessionId, speakOnDevice, stop],
  );

  return { speak, stop, speakingKey, loadingKey, problem, clearProblem: () => setProblem(null) };
}
