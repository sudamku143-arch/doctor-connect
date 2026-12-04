import { describe, expect, it } from "vitest";
import { loadLanguagePacks } from "../src/languagePacks.js";
import { findMedicineViolations } from "../src/safety/medicineGuard.js";

const packs = [...loadLanguagePacks().values()];
const reference = packs.find((p) => p.code === "en")!;

describe("language packs", () => {
  it("ships the 4 launch languages", () => {
    expect(packs.map((p) => p.code).sort()).toEqual(["en", "hi", "hinglish", "or"]);
  });
  for (const pack of packs) {
    it(`${pack.code}: has every UI string the app uses`, () => {
      expect(Object.keys(pack.ui).sort()).toEqual(Object.keys(reference.ui).sort());
    });
    it(`${pack.code}: has every red-flag category`, () => {
      expect(pack.red_flags.map((r) => r.id).sort()).toEqual(reference.red_flags.map((r) => r.id).sort());
    });
    it(`${pack.code}: canned replies contain no medicine or dose`, () => {
      expect(findMedicineViolations([pack.greeting, pack.fallback_reply, pack.refusal_reply].join("\n"))).toEqual([]);
    });
  }
});
