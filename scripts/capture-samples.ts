/** Saves real API answers in src/samples/api, so that checkers can be built and tested offline. */
import { mkdirSync, writeFileSync } from "node:fs";
import { loadKey } from "../src/key.ts";
import { Router, type CallRequest } from "../src/router.ts";

const folder = new URL("../src/samples/api/", import.meta.url);
const router = new Router({ apiKey: loadKey() });

const rate = (quote: string): CallRequest => ({
  routeId: "frankfurter:get:/rate/{base}/{quote}",
  pathParams: { base: "USD", quote },
});
const vulnerabilities = (name: string, version: string): CallRequest => ({
  routeId: "osv:post:/v1/query",
  body: { package: { ecosystem: "npm", name }, version },
  idempotent: true,
});
// OSV answers {} for a safe package and for one that does not exist, so we look the package up too.
const registry = (name: string, version: string): CallRequest => ({
  routeId: "firecrawl:post:/scrape",
  body: {
    url: `https://api.deps.dev/v3/systems/npm/packages/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}`,
    formats: ["rawHtml"],
    onlyMainContent: false,
  },
  idempotent: true,
});
const paper = (doi: string): CallRequest => ({
  routeId: "openalex:get:/works",
  query: { filter: `doi:${doi}`, select: "id,doi,title,publication_year,is_retracted" },
});
const company = (name: string): CallRequest => ({
  routeId: "gleif:get:/lei-records",
  query: { "filter[entity.legalName]": name, "page[size]": "5" },
});
const place = (name: string): CallRequest => ({
  routeId: "open-meteo-geocoding:get:/v1/search",
  query: { name, count: "5" },
});

const requests: Record<string, CallRequest> = {
  "exchange-rate": rate("INR"),
  "exchange-rate-backup": { routeId: "frankfurter:get:/rates", query: { base: "USD", quotes: "INR" } },
  "package-vulnerable": vulnerabilities("lodash", "4.17.21"),
  "package-no-vulnerabilities": vulnerabilities("is-odd", "3.0.1"),
  "package-exists": registry("is-odd", "3.0.1"),
  "package-missing": registry("no-such-package-zzqq-1", "1.0.0"),
  "paper-ok": paper("10.1038/nature14539"),
  "paper-retracted": paper("10.1016/s0140-6736(97)11096-0"),
  "paper-missing": paper("10.9999/none.zzz"),
  "company-active": company("Infosys Limited"),
  "company-missing": company("No Such Company Zzqq"),
  "place-pune": place("Pune"),
  "place-mumbai": place("Mumbai"),
  "place-ambiguous": place("Springfield"),
  "place-missing": place("Zzqqxx"),
  weather: {
    routeId: "open-meteo:get:/v1/forecast",
    query: { latitude: "18.52", longitude: "73.86", daily: "precipitation_sum", forecast_days: "3", timezone: "auto" },
  },
  "road-distance": {
    routeId: "graphhopper:get:/route",
    query: { point: ["19.07,72.88", "18.52,73.86"], profile: "car", calc_points: "false", instructions: "false" },
  },
};

mkdirSync(folder, { recursive: true });
await Promise.all(
  Object.entries(requests).map(async ([name, request]) => {
    try {
      const { body } = await router.call<{ meta?: Record<string, unknown> }>(request);
      delete body.meta?.notice; // advertising text from OpenAlex
      const { routeId, idempotent: _, ...rest } = request;
      const text = `${JSON.stringify({ routeId, request: rest, body }, null, 2)}\n`;
      writeFileSync(new URL(`${name}.json`, folder), text);
      console.log(`saved  ${name} (${text.length} characters)`);
    } catch (error) {
      console.log(`FAILED ${name}: ${error instanceof Error ? error.message : error}`);
      process.exitCode = 1;
    }
  }),
);
