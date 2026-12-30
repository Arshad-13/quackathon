import { RouterError, type CallOptions, type ErrorKind, type FoundRoute, type Router } from "../router.ts";
import type { Step, TraceStep } from "../types.ts";

export type RouteFinder = Pick<Router, "findRoutes">;

const REMEMBER_MS = 10 * 60_000;
type Memory = Map<string, { routes: Promise<FoundRoute[]>; until: number }>;
const memories = new WeakMap<RouteFinder, Memory>();

export const serviceOf = (routeId: string) => routeId.split(":", 1)[0];

/** The routes to try for a step, in order: the one Produck search found, then the tested backups. */
export async function discover(
  step: Pick<Step, "need" | "accept" | "backupRouteIds">,
  router: RouteFinder,
  record: (step: TraceStep) => void,
  now: () => number = Date.now,
): Promise<string[]> {
  const { need, accept, backupRouteIds } = step;
  const started = now();
  const add = (outcome: TraceStep["outcome"], routeId?: string, message?: string) =>
    record({
      action: "search",
      need,
      ...(routeId && { service: serviceOf(routeId), routeId }),
      outcome,
      ms: now() - started,
      ...(message && { message }),
    });

  let found: string | undefined;
  let remembered = false;
  let problem = "Search found no route we can use";
  let kind: ErrorKind = "not_found";
  try {
    const search = recall(need, router, now, () => add("retry", undefined, "Search did not answer"));
    remembered = search.remembered;
    found = (await search.routes).find(({ routeId }) => accept(routeId))?.routeId;
  } catch (error) {
    // Our own key being rejected would fail every backup too.
    if (error instanceof RouterError && error.kind === "auth") {
      add("failed", undefined, "Produck rejected our key");
      throw error;
    }
    problem = "Search did not answer";
    // Without a backup, the user should hear that the search failed, not that the data is missing.
    kind = error instanceof RouterError ? error.kind : "router";
  }

  if (found) {
    add("ok", found, remembered ? "Remembered from an earlier search" : undefined);
    return [found, ...backupRouteIds.filter((id) => id !== found)];
  }
  if (!backupRouteIds.length) {
    add("failed", undefined, problem);
    throw new RouterError(kind, "discover", problem);
  }
  add("backup", backupRouteIds[0], `${problem}, so we used a tested one`);
  return [...backupRouteIds];
}

/** Checks that need the same thing share one search. Failed and empty searches are forgotten. */
function recall(need: string, router: RouteFinder, now: () => number, onRetry: () => void) {
  let memory = memories.get(router);
  if (!memory) memories.set(router, (memory = new Map()));
  const known = memory.get(need);
  if (known && known.until > now()) return { routes: known.routes, remembered: true };

  const onEvent: CallOptions["onEvent"] = ({ outcome }) => outcome === "retry" && onRetry();
  const entry = { routes: router.findRoutes(need, { onEvent }), until: now() + REMEMBER_MS };
  memory.set(need, entry);
  const forget = () => void (memory.get(need) === entry && memory.delete(need));
  entry.routes.then((routes) => routes.length || forget(), forget);
  return { routes: entry.routes, remembered: false };
}
