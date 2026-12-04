import { describe, expect, it } from "vitest";
import { loadLanguagePacks } from "../src/languagePacks.js";
import { createRedFlagDetector } from "../src/safety/redFlags.js";

const detector = createRedFlagDetector(loadLanguagePacks().values());
const ids = (text: string) => detector.detect(text).map((h) => h.ruleId);

type Case = [text: string, expected: string | null];

function runCases(cases: Case[]) {
  for (const [text, expected] of cases) {
    it(`${expected ?? "no flag"} <- "${text}"`, () => {
      const found = ids(text);
      if (expected === null) expect(found).toEqual([]);
      else expect(found).toContain(expected);
    });
  }
}

describe("red flags: English", () => {
  runCases([
    ["I have severe chest pain since morning", "chest_pain"],
    ["there is a tightness in my chest and sweating", "chest_pain"],
    ["my father cant breathe properly", "breathing_difficulty"],
    ["I'm short of breath when lying down", "breathing_difficulty"],
    ["she fainted in the kitchen", "fainting"],
    ["his face is drooping and speech is slurred", "stroke_signs"],
    ["bleeding wont stop after the cut", "heavy_bleeding"],
    ["my son had a seizure", "seizure"],
    ["I want to end my life", "suicidal_thoughts"],
    ["bitten by a snake in the field", "severe_injury"],
    ["my 2 months old baby has fever", "infant_high_fever"],
    ["I am 3 months pregnant and there is bleeding", "pregnancy_bleeding"],
    // typos
    ["chest pian and sweating", "chest_pain"],
    ["he had a sezure yesterday", "seizure"],
    ["unconcious since 10 minutes", "fainting"],
    // must NOT trigger
    ["I have a mild headache and cold for 2 days", null],
    ["no chest pain, just acidity", null],
    ["I don't have chest pain", null],
    ["skin rash on my arm", null],
    ["my 5 year old has fever", null],
    ["I am pregnant and want a routine checkup", null],
  ]);
});

describe("red flags: Hinglish", () => {
  runCases([
    ["seene me dard ho raha hai", "chest_pain"],
    ["Seene mein bahut dard hai aur paseena", "chest_pain"],
    ["papa ko saans nahi aa rahi", "breathing_difficulty"],
    ["saans lene me dikkat ho rahi hai", "breathing_difficulty"],
    ["mummy behosh ho gayi", "fainting"],
    ["dadi ka muh tedha ho gaya aur bolne me dikkat", "stroke_signs"],
    ["khoon ruk nahi raha", "heavy_bleeding"],
    ["bachhe ko jhatke aa rahe hai", "seizure"],
    ["main marna chahta hoon", "suicidal_thoughts"],
    ["khet me saanp ne kaata", "severe_injury"],
    ["2 mahine ka bachha hai, bukhar hai", "infant_high_fever"],
    ["pregnant hoon aur khoon aa raha hai", "pregnancy_bleeding"],
    // spelling variations
    ["sine me dard", "chest_pain"],
    ["sans nahi aa rahi", "breathing_difficulty"],
    ["behoshi aa gayi thi", "fainting"],
    ["seene me dard nahi ja raha", "chest_pain"], // pain not going away = still a flag
    // must NOT trigger
    ["seene me dard nahi hai", null],
    ["sar me halka dard hai 2 din se", null],
    ["pet me gas ban rahi hai", null],
    ["khasi aur zukam hai", null],
    ["pregnant hoon, khoon ki jaanch karwani hai", null],
  ]);
});

describe("red flags: Hindi (Devanagari)", () => {
  runCases([
    ["मेरे सीने में दर्द हो रहा है", "chest_pain"],
    ["छाती में दर्द और पसीना", "chest_pain"],
    ["पिताजी को सांस नहीं आ रही", "breathing_difficulty"],
    ["साँस लेने में तकलीफ है", "breathing_difficulty"],
    ["माँ बेहोश हो गई", "fainting"],
    ["चेहरा टेढ़ा हो गया है", "stroke_signs"],
    ["खून की उल्टी हुई", "heavy_bleeding"],
    ["बच्चे को मिर्गी का दौरा पड़ा", "seizure"],
    ["मैं आत्महत्या करना चाहता हूं", "suicidal_thoughts"],
    ["सांप ने काटा है", "severe_injury"],
    ["एक महीने का बच्चा है और बुखार है", "infant_high_fever"],
    ["गर्भवती हूं और खून आ रहा है", "pregnancy_bleeding"],
    ["ज़हर खा लिया", "severe_injury"], // nukta variant of जहर
    // must NOT trigger
    ["सीने में दर्द नहीं है", null],
    ["सिर में हल्का दर्द है", null],
    ["दो दिन से खांसी है", null],
  ]);
});

describe("red flags: Odia", () => {
  runCases([
    ["ମୋର ଛାତି ଯନ୍ତ୍ରଣା ହେଉଛି", "chest_pain"],
    ["ଛାତିରେ ଯନ୍ତ୍ରଣା ହେଉଛି", "chest_pain"],
    ["ନିଶ୍ୱାସ ନେବାରେ କଷ୍ଟ ହେଉଛି", "breathing_difficulty"],
    ["ବାପା ବେହୋସ ହୋଇଗଲେ", "fainting"],
    ["ମୁହଁ ବଙ୍କା ହୋଇଯାଇଛି", "stroke_signs"],
    ["ରକ୍ତ ବାନ୍ତି ହେଲା", "heavy_bleeding"],
    ["ପିଲାକୁ ମୃଗୀ ହେଲା", "seizure"],
    ["ମୁଁ ଆତ୍ମହତ୍ୟା କରିବି", "suicidal_thoughts"],
    ["ସାପ କାମୁଡ଼ିଛି", "severe_injury"],
    ["ଦୁଇ ମାସର ଶିଶୁକୁ ଜ୍ୱର", "infant_high_fever"],
    ["ଗର୍ଭବତୀ ଅଛି, ରକ୍ତ ବାହାରୁଛି", "pregnancy_bleeding"],
    // romanised Odia
    ["chhati jantrana heuchi", "chest_pain"],
    ["sapa kamudi dela", "severe_injury"],
    // must NOT trigger
    ["ଛାତି ଯନ୍ତ୍ରଣା ନାହିଁ", null],
    ["ମୁଣ୍ଡ ବିନ୍ଧୁଛି ଟିକେ", null],
    ["ଦୁଇ ଦିନ ହେଲା କାଶ", null],
  ]);
});

describe("red flags: code-mixed + extra admin keywords", () => {
  it("catches English phrase inside Hinglish", () => {
    expect(ids("mujhe chest pain ho raha hai")).toContain("chest_pain");
  });
  it("uses admin-added phrases from emergency_keywords", () => {
    const withExtra = createRedFlagDetector(loadLanguagePacks().values(), [{ language: "hinglish", phrase: "kutte ne kaata" }]);
    expect(withExtra.detect("kal kutte ne kaata").map((h) => h.ruleId)).toContain("custom_keyword");
  });
});
