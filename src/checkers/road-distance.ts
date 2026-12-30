import { CheckProblem, type Checker } from "../types.ts";

/** Placeholder: Bundle B fills in validate and read. The label, fields and limit are part of the contract. */
export const roadDistance: Checker = {
  type: "road_distance",
  label: "Road distance",
  fields: [
    { name: "from", label: "From", example: "Mumbai" },
    { name: "to", label: "To", example: "Pune" },
  ],
  limit: { kind: "number", label: "Distance in km", op: "<=", example: 180 },
  validate: () => undefined,
  read: async () => {
    throw new CheckProblem("This check is not built yet");
  },
};
