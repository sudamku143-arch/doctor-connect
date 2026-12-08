import type { SttProvider, SttRequest, SttResult } from "./types.js";

// DEMO VOICE - used when SARVAM_API_KEY is not set (see createVoiceProviders).
// The app really records the patient's voice and uploads it, but nothing
// listens to it: this returns a fixed sample answer for the current step of
// the demo intake script (complaint, duration, severity, other symptoms,
// medicines). The app puts it in the text box so the patient can edit it
// before sending, exactly as with a real transcript.
//
// There is no demo TTS: without Sarvam the app reads replies aloud with the
// phone's own voice (expo-speech).

const SAMPLES: Record<string, string[]> = {
  hinglish: [
    "Mujhe 3 din se bukhar aur sar dard hai",
    "3 din se",
    "6",
    "Thodi kamzori hai, aur kuch nahi",
    "Koi dawai nahi le raha, allergy bhi nahi hai",
  ],
  hi: [
    "मुझे 3 दिन से बुखार और सिर दर्द है",
    "3 दिन से",
    "6",
    "थोड़ी कमज़ोरी है, और कुछ नहीं",
    "कोई दवा नहीं ले रहा, एलर्जी भी नहीं है",
  ],
  or: [
    "ମୋର 3 ଦିନ ହେଲା ଜ୍ୱର ଓ ମୁଣ୍ଡ ବିନ୍ଧା ହେଉଛି",
    "3 ଦିନ ହେଲା",
    "6",
    "ଟିକେ ଦୁର୍ବଳ ଲାଗୁଛି, ଆଉ କିଛି ନାହିଁ",
    "କୌଣସି ଔଷଧ ନେଉନାହିଁ, ଆଲର୍ଜି ମଧ୍ୟ ନାହିଁ",
  ],
  en: [
    "I have had fever and a headache for 3 days",
    "3 days",
    "6",
    "A little weakness, nothing else",
    "I am not taking any medicines and have no allergies",
  ],
};

export class DemoSttProvider implements SttProvider {
  readonly name = "demo";
  readonly model = "demo-sample";

  async transcribe(request: SttRequest): Promise<SttResult> {
    const samples = SAMPLES[request.chatLanguage] ?? SAMPLES.en!;
    const text = samples[Math.min(Math.max(request.patientTurns, 0), samples.length - 1)]!;
    return { text, languageCode: request.languageCode };
  }
}
