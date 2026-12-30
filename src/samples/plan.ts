import type { Plan } from "../types.ts";

/** A made-up research trip that uses all six assumption types. */
export const samplePlan: Plan = {
  version: 1,
  name: "Research trip near Pune",
  assumptions: [
    {
      id: "dollar",
      type: "exchange_rate",
      statement: "$1 costs at most ₹86",
      input: { base: "USD", quote: "INR" },
      limit: { op: "<=", value: 86 },
    },
    {
      id: "lodash",
      type: "package_security",
      statement: "lodash 4.17.21 has no known vulnerabilities",
      input: { ecosystem: "npm", name: "lodash", version: "4.17.21" },
      limit: { op: "<=", value: 0 },
    },
    {
      id: "study",
      type: "paper_status",
      statement: "The study behind our method has not been retracted",
      input: { doi: "10.1038/nature14539" },
      limit: { op: "=", value: false },
    },
    {
      id: "supplier",
      type: "company_status",
      statement: "Our supplier, Infosys Limited, is an active company",
      input: { name: "Infosys Limited" },
      limit: { op: "=", value: "ACTIVE" },
    },
    {
      id: "rain",
      type: "weather",
      statement: "Pune gets at most 10 mm of rain over the next 3 days",
      input: { place: "Pune", days: "3" },
      limit: { op: "<=", value: 10 },
    },
    {
      id: "drive",
      type: "road_distance",
      statement: "Pune is at most 150 km from Mumbai by road",
      input: { from: "Mumbai", to: "Pune" },
      limit: { op: "<=", value: 150 },
    },
  ],
  parts: [
    { id: "budget", name: "Equipment budget", dependsOn: ["dollar", "supplier"] },
    { id: "analysis", name: "Data analysis", dependsOn: ["lodash", "study"] },
    { id: "visit", name: "Site visit", dependsOn: ["rain", "drive", "budget"] },
  ],
};
