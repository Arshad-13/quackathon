import { createHash } from "node:crypto";
import { validatePlan } from "../plan/validate.ts";
import type { Plan, PlanReport } from "../types.ts";
import { rateLimit } from "./check-limits.ts";
import { checkReport } from "./check-report.ts";
import { acceptsJson, MAX_BODY_BYTES, readJson, requestPolicy, RequestProblem } from "./check-request.ts";

const CACHE_TTL_MS = 2 * 60_000;
const CACHE_ENTRIES = 64;
const MAX_CACHED_REPORT_BYTES = 64 * 1024;
const MAX_EXECUTIONS = 2;
const EXECUTION_TIMEOUT_MS = 53_000;
const BUSY_RETRY_SECONDS = 5;
const SAFE_ERROR = "FactLock could not complete the plan check";

type Options = {
  env?: Parameters<typeof requestPolicy>[0];
  now?: () => number;
  bodyTimeoutMs?: number;
  executionTimeoutMs?: number;
  protectedKey?: () => string | undefined;
};

type JobResult = { body: string; cacheable: boolean };
type CacheEntry = { body: string; expires: number };
type Failure = { status: number; message: string; retry?: number };

export function createCheckHandler(runPlan: (plan: Plan) => Promise<PlanReport>, options: Options = {}) {
  const now = options.now ?? Date.now;
  const policy = requestPolicy(options.env ?? process.env);
  const admitRequest = rateLimit(120, 12, now);
  const admitExecution = rateLimit(12, 3, now);
  const cache = new Map<string, CacheEntry>();
  const running = new Map<string, Promise<JobResult>>();
  const timeoutMs = options.executionTimeoutMs ?? EXECUTION_TIMEOUT_MS;

  function start(key: string, plan: Plan) {
    const expires = now() + timeoutMs;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new RequestProblem(504, "The plan check did not finish in time")), timeoutMs);
    });
    const work = Promise.resolve().then(async () => {
      const report = await checkReport(plan, runPlan);
      const body = JSON.stringify(report);
      assertNoKey(body, options.protectedKey?.());
      return { body, cacheable: report.results.every(({ status }) => status !== "unchecked") };
    }).catch(() => {
      throw new Error(SAFE_ERROR);
    });
    const response = Promise.race([work, deadline]);
    running.set(key, response);
    // The HTTP deadline does not cancel runPlan. Keep its slot until the engine settles.
    void work.then((result) => {
      if (now() >= expires || !result.cacheable || Buffer.byteLength(result.body) > MAX_CACHED_REPORT_BYTES) return;
      if (cache.size >= CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(key, { body: result.body, expires: now() + CACHE_TTL_MS });
    }, () => {}).finally(() => {
      clearTimeout(timer);
      running.delete(key);
    });
    return response;
  }

  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return failure({ status: 405, message: "Use POST to check a plan" });
    if (!policy.allows(request)) return failure({ status: 403, message: "Check plans from the FactLock website" });

    const visitor = policy.visitor(request);
    const retry = admitRequest(visitor);
    if (retry) return failure({ status: 429, message: "Too many check requests. Try again shortly", retry });
    if (!acceptsJson(request.headers))
      return failure({ status: 415, message: "Use application/json with UTF-8 encoding" });

    try {
      const checked = validatePlan(await readJson(request, options.bodyTimeoutMs));
      if (!checked.ok) {
        const message = checked.problems.join(". ").slice(0, MAX_BODY_BYTES);
        assertNoKey(JSON.stringify(message), options.protectedKey?.());
        return failure({ status: 400, message });
      }

      // Validation rebuilds the plan in a fixed field order and strips unrecognized top-level fields.
      // Include the full normalized plan, thresholds, and visitor scope in the cache identity.
      const key = createHash("sha256").update(JSON.stringify([visitor, checked.plan])).digest("hex");
      const time = now();
      for (const [id, entry] of cache) if (entry.expires <= time) cache.delete(id);
      const saved = cache.get(key);
      if (saved) return reportResponse(saved.body, "hit");
      const existing = running.get(key);
      if (existing) return reportResponse((await existing).body, "shared");

      if (running.size >= MAX_EXECUTIONS)
        return failure({ status: 429, message: "FactLock is checking other plans. Try again shortly", retry: BUSY_RETRY_SECONDS });
      const wait = admitExecution(visitor);
      if (wait) return failure({ status: 429, message: "Too many new plan checks. Try again shortly", retry: wait });
      return reportResponse((await start(key, checked.plan)).body, "miss");
    } catch (error) {
      if (error instanceof RequestProblem) return failure({ status: error.status, message: error.message });
      // A RouterError can carry raw provider text. Never serialize or log the caught object.
      return failure({ status: 503, message: SAFE_ERROR });
    }
  };
}

function assertNoKey(body: string, key: string | undefined) {
  if (key && (body.includes(JSON.stringify(key).slice(1, -1)) || body.includes(encodeURIComponent(key))))
    throw new Error("Unsafe verification response");
}

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

function reportResponse(body: string, cache: "hit" | "shared" | "miss") {
  return new Response(body, {
    headers: { ...privateHeaders, "Content-Type": "application/json", "X-FactLock-Cache": cache },
  });
}

function failure({ status, message, retry }: Failure) {
  return Response.json({ error: message }, {
    status,
    headers: {
      ...privateHeaders,
      ...(retry && { "Retry-After": String(retry) }),
      ...(status === 405 && { Allow: "POST" }),
    },
  });
}
