import { compareChecks } from "./compare.ts";
import type { CheckResult, PlanReport, Status, Value } from "../types.ts";

type Env = Readonly<Record<string, string | undefined>>;
const planIdPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const words: Record<Status, string> = {
  holds: "Holds", broken: "Broken", at_risk: "At risk", unchecked: "Unchecked",
};

function clipped(value: string, max: number) {
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return clean.length > max ? (clean.slice(0, max - 1) + "…").toWellFormed() : clean;
}

function reading(value: Value | undefined, unit?: string) {
  if (value === undefined) return "Unavailable";
  return clipped(`${value}${unit ? " " + unit : ""}`, 80);
}

function observation(result: CheckResult) {
  return result.status === "unchecked" ? "Unavailable" : reading(result.actual, result.unit);
}

function savedPlanUrl(base: string | undefined, id: string | undefined) {
  if (!base || !id || !planIdPattern.test(id)) return;
  try {
    const url = new URL(base);
    if (url.protocol === "https:" && !url.username && !url.password)
      return new URL(`/plans/${id}`, url.origin).href;
  } catch {}
}

export function discordSummary(
  current: PlanReport,
  previous: PlanReport | undefined,
  options: { planId?: string; baseURL?: string; test?: boolean } = {},
) {
  if (!previous) return;
  const { changes } = compareChecks(current, previous);
  if (!changes.length) return;
  const fields = changes.map(({ id, previousId, statement, from, to }) => {
    const before = previous.results.find(({ assumptionId }) => assumptionId === previousId)!;
    const after = current.results.find(({ assumptionId }) => assumptionId === id)!;
    const { limit } = current.plan.assumptions.find((assumption) => assumption.id === id)!;
    const availability = to === "unchecked" ? " · Now unavailable" : from === "unchecked" ? " · Available again" : "";
    const recovered = (from === "broken" && (to === "holds" || to === "at_risk")
      || from === "at_risk" && to === "holds") ? " · Recovered" : "";
    return {
      name: clipped(statement, 170) || "Assumption",
      value: `${words[from]} → ${words[to]}${availability || recovered}\n` +
        `Previous: ${observation(before)} · Current: ${observation(after)}\n` +
        `Threshold: ${limit.op} ${reading(limit.value, after.unit || before.unit)}`,
    };
  });
  const affected = new Set(current.affected.map(({ partId }) => partId));
  const parts = clipped(current.plan.parts.filter(({ id }) => affected.has(id)).map(({ name }) => name).join(", "), 480);
  const url = !options.test && savedPlanUrl(options.baseURL, options.planId);
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      author: { name: "FactLock" },
      title: clipped(`${options.test ? "[TEST] " : ""}${current.plan.name}`, 180) || "Saved plan",
      description: `${changes.length} assumption status ${changes.length === 1 ? "change" : "changes"}` +
        (options.test ? " · Sample data" : "") + `\nAffected plan components: ${parts || "None"}`,
      color: changes.some(({ to }) => to === "broken") ? 0xc0392b
        : changes.some(({ to }) => to === "at_risk" || to === "unchecked") ? 0xb97412 : 0x237c52,
      fields,
      timestamp: current.checkedAt,
      ...(url && { url }),
    }],
  };
}

export type DiscordPayload = NonNullable<ReturnType<typeof discordSummary>>;

export function discordConnectionTest(service: "Discord" | "Slack" = "Discord"): DiscordPayload {
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      author: { name: "FactLock" },
      title: `[TEST] ${service} connection`,
      description: "This is a test of your saved webhook. No plan checks were run.",
      color: 0x237c52,
      fields: [],
      timestamp: new Date().toISOString(),
    }],
  };
}

export function discordUrl(raw: string | undefined): URL | undefined {
  try {
    if (!raw || raw.length > 512) return;
    const url = new URL(raw.trim());
    if (url.origin !== "https://discord.com" || url.username || url.password || url.search || url.hash ||
        !/^\/api\/(?:v10\/)?webhooks\/\d{17,20}\/[\w-]+$/.test(url.pathname)) return;
    return url;
  } catch {}
}

export function discordWebhook(raw: string | undefined, send = fetch) {
  const url = discordUrl(raw);
  if (!url) return;
  url.searchParams.set("wait", "true");
  const token = url.pathname.split("/").at(-1)!;
  return async (payload: DiscordPayload): Promise<boolean> => {
    try {
      const body = JSON.stringify(payload);
      if (body.includes(token)) return false;
      const response = await send(url, {
        method: "POST", headers: { "Content-Type": "application/json" }, body,
        signal: AbortSignal.timeout(5000), redirect: "error",
      });
      await response.body?.cancel();
      return response.ok;
    } catch {
      return false;
    }
  };
}

export function discordNotifications(env: Env, baseURL?: string, send = fetch) {
  const deliver = discordWebhook(env.FACTLOCK_DISCORD_WEBHOOK_URL, send);
  const allowed = new Set((env.FACTLOCK_DISCORD_PLAN_IDS ?? "").split(",").map((id) => id.trim().toLowerCase())
    .filter((id) => planIdPattern.test(id)));
  if (!deliver || !allowed.size) return;
  return { allows: (id: string) => allowed.has(id.toLowerCase()), deliver, baseURL };
}
