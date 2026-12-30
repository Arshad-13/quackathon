import { CheckProblem, type Checker } from "../types.ts";

/** Placeholder: Bundle B fills in validate and read. The label, fields and limit are part of the contract. */
export const companyStatus: Checker = {
  type: "company_status",
  label: "Company registration",
  fields: [
    { name: "name", label: "Full legal name", example: "Infosys Limited" },
  ],
  limit: { kind: "fixed", label: "It is an active registered company", limit: { op: "=", value: "ACTIVE" } },
  validate: () => undefined,
  read: async () => {
    throw new CheckProblem("This check is not built yet");
  },
};
