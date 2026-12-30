import { CheckProblem, type Checker } from "../types.ts";

/** Placeholder: Bundle A fills in validate and read. The label, fields and limit are part of the contract. */
export const packageSecurity: Checker = {
  type: "package_security",
  label: "Package security",
  fields: [
    { name: "ecosystem", label: "Package registry", example: "npm", options: ["npm", "PyPI", "crates.io", "Go", "Maven", "NuGet"] },
    { name: "name", label: "Package name", example: "lodash" },
    { name: "version", label: "Version", example: "4.17.21" },
  ],
  limit: { kind: "fixed", label: "It has no known vulnerabilities", limit: { op: "<=", value: 0 } },
  validate: () => undefined,
  read: async () => {
    throw new CheckProblem("This check is not built yet");
  },
};
