import type { PlanReport } from "../types.ts";
import { samplePlan } from "./plan.ts";

const checkedAt = "2026-12-30T17:30:00.000Z";

/**
 * Covers all four statuses and every kind of trace step. The values are based on live answers from
 * 30 December 2026. The retry, the backup and the supplier's failure are made up.
 */
export const sampleReport: PlanReport = {
  plan: samplePlan,
  checkedAt,
  results: [
    {
      assumptionId: "dollar",
      status: "broken",
      actual: 93.5,
      unit: "INR",
      limitUsed: 1.087,
      source: { name: "Frankfurter", url: "https://frankfurter.dev" },
      matched: "US dollar to Indian rupee, 30 December 2026",
      checkedAt,
      trace: [
        { action: "search", need: "latest exchange rate between two currencies", service: "frankfurter", routeId: "frankfurter:get:/rate/{base}/{quote}", outcome: "ok", ms: 412 },
        { action: "execute", need: "latest exchange rate between two currencies", service: "frankfurter", routeId: "frankfurter:get:/rate/{base}/{quote}", outcome: "ok", ms: 388 },
      ],
    },
    {
      assumptionId: "lodash",
      status: "broken",
      actual: 2,
      unit: "known vulnerabilities",
      source: { name: "OSV", url: "https://osv.dev/list?ecosystem=npm&q=lodash" },
      matched: "lodash 4.17.21 (npm)",
      checkedAt,
      trace: [
        { action: "search", need: "known vulnerabilities for a package version", service: "osv", routeId: "osv:post:/v1/query", outcome: "ok", ms: 367 },
        { action: "execute", need: "known vulnerabilities for a package version", service: "osv", routeId: "osv:post:/v1/query", outcome: "retry", ms: 1204, message: "The service was busy" },
        { action: "execute", need: "known vulnerabilities for a package version", service: "osv", routeId: "osv:post:/v1/query", outcome: "ok", ms: 455 },
      ],
    },
    {
      assumptionId: "study",
      status: "holds",
      actual: false,
      source: { name: "OpenAlex", url: "https://openalex.org/works?filter=doi:10.1038/nature14539" },
      matched: "Deep learning (2015)",
      checkedAt,
      trace: [
        { action: "search", need: "retraction status of a scholarly paper", service: "openalex", routeId: "openalex:get:/works", outcome: "ok", ms: 398 },
        { action: "execute", need: "retraction status of a scholarly paper", service: "openalex", routeId: "openalex:get:/works", outcome: "ok", ms: 611 },
      ],
    },
    {
      assumptionId: "supplier",
      status: "unchecked",
      reason: "The company register did not answer in time",
      checkedAt,
      trace: [
        { action: "search", need: "legal entity registration of a company", service: "gleif", routeId: "gleif:get:/lei-records", outcome: "ok", ms: 402 },
        { action: "execute", need: "legal entity registration of a company", service: "gleif", routeId: "gleif:get:/lei-records", outcome: "retry", ms: 8000, message: "No answer in time" },
        { action: "execute", need: "legal entity registration of a company", service: "gleif", routeId: "gleif:get:/lei-records", outcome: "failed", ms: 8000, message: "No answer in time" },
      ],
    },
    {
      assumptionId: "rain",
      status: "holds",
      actual: 0,
      unit: "mm",
      limitUsed: 0,
      source: { name: "Open-Meteo", url: "https://open-meteo.com" },
      matched: "Pune, Maharashtra, India",
      checkedAt,
      trace: [
        { action: "search", need: "coordinates of a place by name", service: "open-meteo-geocoding", routeId: "open-meteo-geocoding:get:/v1/search", outcome: "ok", ms: 420 },
        { action: "execute", need: "coordinates of a place by name", service: "open-meteo-geocoding", routeId: "open-meteo-geocoding:get:/v1/search", outcome: "ok", ms: 233 },
        { action: "search", need: "weather forecast for coordinates", service: "open-meteo", routeId: "open-meteo:get:/v1/forecast", outcome: "backup", ms: 405, message: "Search found no route we can use, so we used a tested one" },
        { action: "execute", need: "weather forecast for coordinates", service: "open-meteo", routeId: "open-meteo:get:/v1/forecast", outcome: "ok", ms: 301 },
      ],
    },
    {
      assumptionId: "drive",
      status: "at_risk",
      actual: 141.7,
      unit: "km",
      limitUsed: 0.945,
      source: { name: "GraphHopper", url: "https://graphhopper.com/maps/" },
      matched: "Mumbai, Maharashtra, India to Pune, Maharashtra, India",
      checkedAt,
      trace: [
        { action: "search", need: "coordinates of a place by name", service: "open-meteo-geocoding", routeId: "open-meteo-geocoding:get:/v1/search", outcome: "ok", ms: 418 },
        { action: "execute", need: "coordinates of a place by name", service: "open-meteo-geocoding", routeId: "open-meteo-geocoding:get:/v1/search", outcome: "ok", ms: 241 },
        { action: "search", need: "driving distance between two points", service: "graphhopper", routeId: "graphhopper:get:/route", outcome: "ok", ms: 390 },
        { action: "execute", need: "driving distance between two points", service: "graphhopper", routeId: "graphhopper:get:/route", outcome: "ok", ms: 356 },
      ],
    },
  ],
  affected: [
    { partId: "budget", because: ["dollar"] },
    { partId: "analysis", because: ["lodash"] },
    { partId: "visit", because: ["dollar"] },
  ],
};
