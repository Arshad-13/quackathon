import { CheckProblem, type Checker } from "../types.ts";

/** Placeholder: Bundle A fills in validate and read. The label, fields and limit are part of the contract. */
export const paperStatus: Checker = {
  type: "paper_status",
  label: "Research paper",
  fields: [
    { name: "doi", label: "DOI", example: "10.1038/nature14539" },
  ],
  limit: { kind: "fixed", label: "It has not been retracted", limit: { op: "=", value: false } },
  validate: () => undefined,
  read: async () => {
    throw new CheckProblem("This check is not built yet");
  },
};
