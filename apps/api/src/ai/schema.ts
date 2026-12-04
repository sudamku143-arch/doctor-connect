import { z } from "zod";

export const URGENCIES = ["emergency", "today", "routine", "unknown"] as const;
export type Urgency = (typeof URGENCIES)[number];

export const SummarySchema = z.object({
  chief_complaint: z.string(),
  duration: z.string(),
  severity: z.string(),
  associated_symptoms: z.array(z.string()),
  current_medicines: z.array(z.string()),
  allergies: z.array(z.string()),
  age: z.number().nullable(),
  sex: z.enum(["male", "female", "other"]).nullable(),
  pregnancy: z.boolean().nullable(),
  red_flags: z.array(z.string()),
});
export type TriageSummary = z.infer<typeof SummarySchema>;

export const TurnSchema = z.object({
  reply: z.string().min(1).max(1500),
  next_question: z.string().max(500).nullable(),
  red_flags: z.array(z.string()),
  urgency: z.enum(URGENCIES),
  specialist_code: z.string().nullable(),
  specialist_reason: z.string().max(300),
  ready_for_triage: z.boolean(),
  summary: SummarySchema,
});
export type TurnOutput = z.infer<typeof TurnSchema>;

export const EMPTY_SUMMARY: TriageSummary = {
  chief_complaint: "",
  duration: "",
  severity: "",
  associated_symptoms: [],
  current_medicines: [],
  allergies: [],
  age: null,
  sex: null,
  pregnancy: null,
  red_flags: [],
};

const stringArray = { type: "array", items: { type: "string" } };
const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });

/** Same shape as TurnSchema, as JSON Schema for the provider's structured-output mode. */
export const TURN_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "next_question", "red_flags", "urgency", "specialist_code", "specialist_reason", "ready_for_triage", "summary"],
  properties: {
    reply: { type: "string" },
    next_question: nullable({ type: "string" }),
    red_flags: stringArray,
    urgency: { type: "string", enum: [...URGENCIES] },
    specialist_code: nullable({ type: "string" }),
    specialist_reason: { type: "string" },
    ready_for_triage: { type: "boolean" },
    summary: {
      type: "object",
      additionalProperties: false,
      required: [
        "chief_complaint",
        "duration",
        "severity",
        "associated_symptoms",
        "current_medicines",
        "allergies",
        "age",
        "sex",
        "pregnancy",
        "red_flags",
      ],
      properties: {
        chief_complaint: { type: "string" },
        duration: { type: "string" },
        severity: { type: "string" },
        associated_symptoms: stringArray,
        current_medicines: stringArray,
        allergies: stringArray,
        age: nullable({ type: "number" }),
        sex: nullable({ type: "string", enum: ["male", "female", "other"] }),
        pregnancy: nullable({ type: "boolean" }),
        red_flags: stringArray,
      },
    },
  },
};
