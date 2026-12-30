import { CheckProblem, type Checker } from "../types.ts";

/** Placeholder: Bundle B fills in validate and read. The label, fields and limit are part of the contract. */
export const weather: Checker = {
  type: "weather",
  label: "Rain forecast",
  fields: [
    { name: "place", label: "Place", example: "Pune" },
    { name: "days", label: "Days to add up, starting today (1 to 16)", example: "3" },
  ],
  limit: { kind: "number", label: "Total rain in mm", op: "<=", example: 10 },
  validate: () => undefined,
  read: async () => {
    throw new CheckProblem("This check is not built yet");
  },
};
