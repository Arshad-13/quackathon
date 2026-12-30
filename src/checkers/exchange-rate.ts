import { RouterError } from "../router.ts";
import { CheckProblem, type Checker } from "../types.ts";

// Both take the same request, so either one can stand in for the other.
const ROUTES = ["frankfurter:get:/rate/{base}/{quote}", "frankfurter:get:/rates"];

const code = (value: string | undefined) => (value ?? "").trim().toUpperCase();

export const exchangeRate: Checker = {
  type: "exchange_rate",
  label: "Exchange rate",
  fields: [
    { name: "base", label: "Price of 1", example: "USD" },
    { name: "quote", label: "In this currency", example: "INR" },
  ],
  limit: { kind: "number", label: "It costs", op: "<=", example: 86 },
  validate(input) {
    const base = code(input.base);
    const quote = code(input.quote);
    if (![base, quote].every((value) => /^[A-Z]{3}$/.test(value)))
      return "Enter both currencies as three-letter codes, such as USD and INR";
    if (base === quote) return "Choose two different currencies";
    return undefined;
  },
  async read(input, tools) {
    const base = code(input.base);
    const quote = code(input.quote);
    let answer: unknown;
    try {
      answer = await tools.use({
        need: "latest exchange rate between two currencies",
        accept: (routeId) => ROUTES.includes(routeId),
        backupRouteIds: [...ROUTES],
        request: { pathParams: { base, quote }, query: { base, quotes: quote } },
      });
    } catch (error) {
      // Frankfurter refuses currencies it does not know, which is not an outage.
      if (error instanceof RouterError && (error.kind === "bad_request" || error.kind === "not_found"))
        throw new CheckProblem(`Frankfurter has no rate for ${base} to ${quote}`);
      throw error;
    }
    const { rate, date } = findRate(answer, base, quote);
    return {
      actual: rate,
      unit: quote,
      source: { name: "Frankfurter", url: "https://frankfurter.dev" },
      matched: `1 ${base} in ${quote}${typeof date === "string" ? ` on ${date}` : ""}`,
    };
  },
};

/** One route answers a single entry, the other a list of them. The pair must be the one we asked for. */
function findRate(answer: unknown, base: string, quote: string): { rate: number; date: unknown } {
  for (const entry of Array.isArray(answer) ? answer : [answer]) {
    if (typeof entry !== "object" || entry === null) continue;
    const { rate, date } = entry;
    if (entry.base !== base || entry.quote !== quote) continue;
    if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) return { rate, date };
  }
  throw new CheckProblem(`Frankfurter sent no usable rate for ${base} to ${quote}`);
}
