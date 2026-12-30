import { RouterError, type ErrorKind, type Router } from "../router.ts";
import { CheckProblem, type Assumption, type AssumptionType, type Checker } from "../types.ts";
import type { CheckResult, Plan, Step, Tools, TraceStep } from "../types.ts";
import { discover, inTime, serviceOf } from "./discover.ts";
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
  const signal = AbortSignal.timeout(timeLimitMs);
  const log = traceLog(signal);
  // Copies the trace, because a call the checker did not wait for may still add to it.
  const finish = (result: Pick<CheckResult, "status"> & Partial<CheckResult>): CheckResult => ({
    assumptionId,
    ...result,
    checkedAt: new Date().toISOString(),
    trace: [...log.trace],
  });
  try {
    const checker = Object.hasOwn(checkers, type) ? checkers[type] : undefined;
    if (!checker) throw new CheckProblem("FactLock can't check this kind of assumption");
    const problem = checker.validate(input);
    if (problem) throw new CheckProblem(problem);
    const tools: Tools = { use: (step) => use(step, router, signal, log) };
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

/** The trace of one check. When time runs out it notes the steps still running, then takes no more. */
function traceLog(signal: AbortSignal) {
  const trace: TraceStep[] = [];
  const running = new Set<() => TraceStep>();
  // Added before any call listens to the signal, so it hears the abort first.
  const cutOffAll = () => trace.push(...[...running].map((cutOff) => cutOff()));
  signal.addEventListener("abort", cutOffAll, { once: true });
  return {
    trace,
    record: (entry: TraceStep) => void (signal.aborted || trace.push(entry)),
    start(step: Pick<TraceStep, "action" | "need" | "service" | "routeId">) {
      let started = Date.now();
      const cutOff = (): TraceStep =>
        ({ ...step, outcome: "failed", ms: Date.now() - started, message: TOO_SLOW });
      running.add(cutOff);
      return { restart: () => void (started = Date.now()), end: () => void running.delete(cutOff) };
    },
  };
}

/** Runs one step on the first route that works, and records everything Produck did. */
async function use(
  step: Step,
  router: RunOptions["router"],
  signal: AbortSignal,
  log: ReturnType<typeof traceLog>,
): Promise<unknown> {
  const { need, request } = step;
  const search = log.start({ action: "search", need });
  const routeIds = await discover(step, router, log.record).finally(search.end);
  const errors: RouterError[] = [];
  for (const [index, routeId] of routeIds.entries()) {
    signal.throwIfAborted();
    const add = (outcome: TraceStep["outcome"], ms: number, message?: string) =>
      log.record({
        action: "execute",
        need,
        service: serviceOf(routeId),
        routeId,
        outcome,
        ms,
        ...(message && { message }),
      });
    let ms = 0;
    const running = log.start({ action: "execute", need, service: serviceOf(routeId), routeId });
    try {
      // A checker only reads data, so every step is safe to repeat.
      const result = await router.call({ routeId, ...request, idempotent: true }, {
        signal,
        onEvent: (event) => {
          ms = event.ms;
          if (event.outcome !== "retry") return;
          add("retry", ms, event.kind && REASONS[event.kind]);
          running.restart();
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
      add(last ? "failed" : "backup", ms, REASONS[kindOf(error)]);
      if (error.kind === "auth") throw error;
    } finally {
      running.end();
    }
  }
  // What the service itself said tells the user most, above all "your input is wrong".
  const answered = errors.filter(({ status }) => status !== undefined);
  const aboutInput = answered.find(({ kind }) => kind === "bad_request" || kind === "not_found");
  throw aboutInput ?? answered.at(-1) ?? errors.at(-1);
}

/** Without a status, "not found" is about Produck's route, not about the data. */
function kindOf({ kind, status }: RouterError): ErrorKind {
  return kind === "not_found" && status === undefined ? "router" : kind;
}

function reasonFor(error: unknown): string {
  if (error instanceof CheckProblem) return error.message;
  if (error instanceof RouterError) return REASONS[kindOf(error)];
  console.error("A checker failed unexpectedly:", error);
  return "Something went wrong in this check";
}
