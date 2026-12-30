import { readFileSync } from "node:fs";

/** A real API answer saved by scripts/capture-samples.ts. For tests only: it reads from disk. */
export function loadSample(name: string): { routeId: string; request: unknown; body: unknown } {
  return JSON.parse(readFileSync(new URL(`./api/${name}.json`, import.meta.url), "utf8"));
}
