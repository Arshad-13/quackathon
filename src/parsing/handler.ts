import { rateLimit } from "../server/check-limits.ts";
import { acceptsJson, readJson, requestPolicy, RequestProblem } from "../server/check-request.ts";
import { MAX_PROSE, readExtraction } from "./extraction.ts";
import { InferenceBusy } from "./inference.ts";

type Infer = (prose: string, signal: AbortSignal) => Promise<unknown>;
type Env = Parameters<typeof requestPolicy>[0];

/** Lets the page hide the feature when no AI service is set up. Says nothing else. */
export function parseStatus(infer: Infer | undefined): Response {
  return Response.json({ enabled: !!infer }, { headers: { "Cache-Control": "no-store" } });
}

export function createParseHandler(infer: Infer | undefined, env: Env) {
  const policy = requestPolicy(env);
  const admit = rateLimit(12, 4, () => performance.now());
  let active = 0;
  return async (request: Request): Promise<Response> => {
    const fail = (status: number, error: string, retry?: number) => Response.json({ error }, {
      status, headers: { "Cache-Control": "no-store", ...(retry && { "Retry-After": String(retry) }) },
    });
    if (request.method !== "POST") return fail(405, "Use POST to extract a plan.");
    if (!policy.allows(request)) return fail(403, "Extract plans from the FactLock website.");
    if (!acceptsJson(request.headers)) return fail(415, "Send the written plan as JSON.");
    if (!infer) return fail(503, "Plan extraction is unavailable. You can still build your plan manually.");
    let input: unknown;
    try {
      input = await readJson(request);
    } catch (error) {
      if (error instanceof RequestProblem) return fail(error.status, error.message);
      return fail(400, "Could not read the written plan.");
    }
    const prose = input && typeof input === "object" && "text" in input && typeof input.text === "string"
      ? input.text.trim() : "";
    if (!prose || prose.length > MAX_PROSE) return fail(400, `Enter a plan of 1 to ${MAX_PROSE} characters.`);
    if (active >= 2) return fail(429, "Plan extraction is busy. Try again shortly.", 5);
    const retry = admit(policy.visitor(request));
    if (retry) return fail(429, "Too many extraction requests. Try again shortly.", retry);
    active++;
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]);
      const output = await infer(prose, signal);
      return Response.json(readExtraction(output, prose), { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof InferenceBusy)
        return fail(429, "The extraction provider is at its request limit. Try again shortly.", error.retryAfter);
      return fail(502, "Could not extract a plan. Try again or add assumptions manually.");
    } finally {
      active--;
    }
  };
}
