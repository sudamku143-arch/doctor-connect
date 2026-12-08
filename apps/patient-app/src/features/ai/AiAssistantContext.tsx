import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getAiLanguages, type AiChatMessage, type AiLanguage, type AiSessionResult, type AiVoiceSettings } from "@/lib/api/ai";

const LANGUAGE_KEY = "aiAssistantLanguage";

// Used only if the backend can't be reached, so the error screen is readable.
const OFFLINE_STRINGS: Record<string, string> = {
  error_generic: "Kuch gadbad ho gayi. Thodi der baad phir koshish karein. / Something went wrong, please try again.",
  disclaimer: "Ye AI sahayak hai, doctor nahi. Final salah doctor hi denge.",
  // Voice strings, in case the backend's language packs don't have them yet.
  voice_tap_to_speak: "Mic dabaiye aur boliye",
  voice_listening: "Sun raha hoon... ho jaye to stop dabaiye",
  voice_transcribing: "Aapki awaaz samajh raha hoon...",
  voice_check_text: "Text check karein, phir bhejein",
  voice_error: "Saaf sunai nahi diya. Phir se boliye ya likhiye.",
  voice_permission: "Bolne ke liye microphone ki permission dijiye",
  voice_listen: "Suniye",
  voice_stop: "Rokein",
  voice_no_voice: "Is bhasha ki awaaz aapke phone par nahi hai",
  voice_demo_note: "Demo: mic ek sample jawab bhar deta hai",
};

const NO_VOICE: AiVoiceSettings = { enabled: false, demo: false, tts: "device", maxSeconds: 60 };

interface AiAssistantContextValue {
  languages: AiLanguage[];
  languagesLoading: boolean;
  languagesError: boolean;
  /** Backend has no real AI key: scripted questions only. Shown on every AI screen. */
  demoMode: boolean;
  /** What the backend offers for speaking and listening. */
  voice: AiVoiceSettings;
  reloadLanguages: () => void;
  languageCode: string | null;
  setLanguageCode: (code: string) => void;
  /** UI string in the chosen language (falls back to English, then the key). */
  t: (key: string) => string;
  tList: (key: string) => string[];
  familyMemberId: string | null;
  setFamilyMemberId: (id: string | null) => void;
  sessionId: string | null;
  /** Begin a new chat: resets result/emergency state and seeds the greeting. */
  beginSession: (id: string, messages: AiChatMessage[], maxTurns: number) => void;
  initialMessages: AiChatMessage[];
  maxTurns: number;
  result: AiSessionResult | null;
  setResult: (result: AiSessionResult | null) => void;
  emergencyFlags: string[];
  setEmergencyFlags: (flags: string[]) => void;
}

const AiAssistantContext = createContext<AiAssistantContextValue | null>(null);

export function AiAssistantProvider({ children }: { children: ReactNode }) {
  const [languages, setLanguages] = useState<AiLanguage[]>([]);
  const [languagesLoading, setLanguagesLoading] = useState(true);
  const [languagesError, setLanguagesError] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [voice, setVoice] = useState<AiVoiceSettings>(NO_VOICE);
  const [languageCode, setLanguageCodeState] = useState<string | null>(null);
  const [familyMemberId, setFamilyMemberId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [initialMessages, setInitialMessages] = useState<AiChatMessage[]>([]);
  const [maxTurns, setMaxTurns] = useState(12);
  const [result, setResult] = useState<AiSessionResult | null>(null);
  const [emergencyFlags, setEmergencyFlags] = useState<string[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getAiLanguages(), AsyncStorage.getItem(LANGUAGE_KEY).catch(() => null)])
      .then(([{ languages: list, demoMode: demo, voice: voiceSettings }, stored]) => {
        if (cancelled) return;
        setLanguages(list);
        setDemoMode(demo);
        setVoice(voiceSettings);
        if (stored && list.some((l) => l.code === stored)) setLanguageCodeState(stored);
      })
      .catch(() => !cancelled && setLanguagesError(true))
      .finally(() => !cancelled && setLanguagesLoading(false));
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const setLanguageCode = useCallback((code: string) => {
    setLanguageCodeState(code);
    AsyncStorage.setItem(LANGUAGE_KEY, code).catch(() => undefined);
  }, []);

  const value = useMemo<AiAssistantContextValue>(() => {
    const current = languages.find((l) => l.code === languageCode);
    const english = languages.find((l) => l.code === "en");
    const lookup = (key: string) => current?.ui[key] ?? english?.ui[key];
    return {
      languages,
      languagesLoading,
      languagesError,
      demoMode,
      voice,
      reloadLanguages: () => {
        setLanguagesLoading(true);
        setLanguagesError(false);
        setReloadKey((k) => k + 1);
      },
      languageCode,
      setLanguageCode,
      t: (key) => {
        const v = lookup(key);
        return typeof v === "string" ? v : (OFFLINE_STRINGS[key] ?? key);
      },
      tList: (key) => {
        const v = lookup(key);
        return Array.isArray(v) ? v : [];
      },
      familyMemberId,
      setFamilyMemberId,
      sessionId,
      beginSession: (id, messages, turns) => {
        setSessionId(id);
        setInitialMessages(messages);
        setMaxTurns(turns);
        setResult(null);
        setEmergencyFlags([]);
      },
      initialMessages,
      maxTurns,
      result,
      setResult,
      emergencyFlags,
      setEmergencyFlags,
    };
  }, [languages, languagesLoading, languagesError, demoMode, voice, languageCode, setLanguageCode, familyMemberId, sessionId, initialMessages, maxTurns, result, emergencyFlags]);

  return <AiAssistantContext.Provider value={value}>{children}</AiAssistantContext.Provider>;
}

export function useAiAssistant() {
  const context = useContext(AiAssistantContext);
  if (!context) throw new Error("useAiAssistant must be used within an AiAssistantProvider");
  return context;
}

/** Specialist name in the chat language. */
export function specialistName(
  specialist: { name_en: string; name_hi: string | null; name_or: string | null } | null,
  languageCode: string | null,
): string {
  if (!specialist) return "";
  if (languageCode === "hi" && specialist.name_hi) return specialist.name_hi;
  if (languageCode === "or" && specialist.name_or) return specialist.name_or;
  return specialist.name_en;
}
