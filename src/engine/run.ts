import { RouterError, type ErrorKind, type Router } from "../router.ts";
import { CheckProblem, type Assumption, type AssumptionType, type Checker } from "../types.ts";
import type { CheckResult, Plan, Step, Tools, TraceStep } from "../types.ts";
import { discover, serviceOf } from "./discover.ts";
import { judge } from "./judge.ts";

export type RunOptions = {
  checkers: Record<AssumptionType, Checker>;
  router: Pick<Router, "findRoutes" | "call">;
  /** How many assumptions to check at the same time. */
  parallel?: number;
  /** How long one assumption may take. */
  timeLimitMs?: number;
};

const TOO_SLOW = "No answer in time";

/** What the user reads when a service fails. Raw errors stay out of the report. */
const REASONS: Record<ErrorKind, string> = {
  auth: "Produck rejected our key",
  connect_required: "This data source needs to be connected in Produck",
  rate_limited: "The data source is limiting requests right now",
  not_found: "The data source has no answer for this",
  bad_request: "The data source did not accept this input",
  upstream: "The data source is having problems",
  network: "Produck could not be reached",
  router: "Produck could not finish this request",
};

/** Checks every assumption against live data. One that fails becomes "unchecked" and never stops the rest. */
export async function runChecks(plan: Plan, options: RunOptions): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const queue = plan.assumptions.entries();
  const worker = async () => {
    for (const [index, assumption] of queue) results[index] = await checkOne(assumption, options);
  };
  await Promise.all(Array.from({ length: options.parallel ?? 5 }, worker));
  return results;
}

async function checkOne(assumption: Assumption, options: RunOptions): Promise<CheckResult> {
  const { checkers, router, timeLimitMs = 25_000 } = options;
  const { id: assumptionId, type, input, limit } = assumption;
  const trace: TraceStep[] = [];
  const signal = AbortSignal.timeout(timeLimitMs);
  // Copies the trace, because a call that ran out of time may still add to it.
  const finish = (result: Pick<CheckResult, "status"> & Partial<CheckResult>): CheckResult => ({
    assumptionId,
    ...result,
    checkedAt: new Date().toISOString(),
    trace: [...trace],
  });
  try {
    const checker = Object.hasOwn(checkers, type) ? checkers[type] : undefined;
    if (!checker) throw new CheckProblem("FactLock can't check this kind of assumption");
    const problem = checker.validate(input);
    if (problem) throw new CheckProblem(problem);
    const tools: Tools = { use: (step) => use(step, router, signal, (entry) => trace.push(entry)) };
    const { actual, unit, source, matched } = await inTime(checker.read(input, tools), signal);
    return finish({
      ...judge(limit, actual),
      actual,
      ...(unit && { unit }),
      source,
      ...(matched && { matched }),
    });
  } catch (error) {
    return finish({ status: "unchecked", reason: signal.aborted ? TOO_SLOW : reasonFor(error) });
  }
}

/** Runs one step on the first route that works, and records everything Produck did. */
async function use(
  step: Step,
  router: RunOptions["router"],
  signal: AbortSignal,
  record: (entry: TraceStep) => void,
): Promise<unknown> {
  const { need, request } = step;
  const routeIds = await discover(step, router, record);
  const errors: RouterError[] = [];
  for (const [index, routeId] of routeIds.entries()) {
    signal.throwIfAborted();
    const add = (outcome: TraceStep["outcome"], ms: number, message?: string) =>
      record({
        action: "execute",
        need,
        service: serviceOf(routeId),
        routeId,
        outcome,
        ms,
        ...(message && { message }),
      });
    let ms = 0;
    try {
      // A checker only reads data, so every step is safe to repeat.
      const result = await router.call({ routeId, ...request, idempotent: true }, {
        signal,
        onEvent: (event) => {
          ms = event.ms;
          if (event.outcome === "retry") add("retry", ms, event.kind && REASONS[event.kind]);
        },
      });
      // A cut-off answer could make a broken assumption look fine.
      if (result.truncated) throw new RouterError("upstream", routeId, "The answer was cut off");
      add("ok", ms);
      return result.body;
    } catch (caught) {
      const error = caught instanceof RouterError ? caught : new RouterError("router", routeId, String(caught));
      errors.push(error);
      const last = error.kind === "auth" || index === routeIds.length - 1;
      add(last ? "failed" : "backup", ms, signal.aborted ? TOO_SLOW : REASONS[error.kind]);
      if (error.kind === "auth") throw error;
    }
  }
  // "Your input is wrong" tells the user more than "the backup is down".
  throw errors.find(({ kind }) => kind === "bad_request" || kind === "not_found") ?? errors.at(-1);
}

function inTime<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    work.then(resolve, reject);
  });
}

function reasonFor(error: unknown): string {
  if (error instanceof CheckProblem) return error.message;
  if (error instanceof RouterError) return REASONS[error.kind];
  console.error("A checker failed unexpectedly:", error);
  return "Something went wrong in this check";
}
