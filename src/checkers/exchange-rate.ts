import { CheckProblem, type Checker } from "../types.ts";

/** Placeholder: Bundle A fills in validate and read. The label, fields and limit are part of the contract. */
export const exchangeRate: Checker = {
  type: "exchange_rate",
  label: "Exchange rate",
  fields: [
    { name: "base", label: "Price of 1", example: "USD" },
    { name: "quote", label: "In this currency", example: "INR" },
  ],
  limit: { kind: "number", label: "It costs", op: "<=", example: 86 },
  validate: () => undefined,
  read: async () => {
    throw new CheckProblem("This check is not built yet");
  },
};
