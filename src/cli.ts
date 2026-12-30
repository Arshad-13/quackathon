import { readFile } from "node:fs/promises";
import { runPlan } from "./engine/index.ts";
import { readPlanFile } from "./plan/file.ts";
import type { Affected, CheckResult, Limit, Plan, PlanReport, Status, Value } from "./types.ts";
import { isReportDate, isStatus, readDailyReport, type DailyReport } from "../app/api/badge/report.ts";

const USAGE = "Usage: node src/cli.ts check factlock.json [--json]";
const labels: Record<Status, string> = { holds: "Holds", at_risk: "At risk", broken: "Broken", unchecked: "Couldn't check" };

type Cli = {
  check: (plan: Plan) => Promise<PlanReport>;
  print: (line: string) => void;
  warn: (line: string) => void;
};

export async function runCli(args: string[], cli: Cli): Promise<number> {
  const [command, path, format] = args;
  if (command !== "check" || !path || path.startsWith("--") ||
      args.length > 3 || (format !== undefined && format !== "--json")) {
    cli.warn(USAGE);
    return 2;
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await readFile(path));
  } catch (error) {
    cli.warn((error as NodeJS.ErrnoException).code === "ENOENT"
      ? "Couldn't find the plan file" : "Couldn't read the plan file as UTF-8");
    return 2;
  }
  const checked = readPlanFile(text);
  if (!checked.ok) {
    cli.warn("Invalid plan: " + checked.problems.map(terminalText).join(". "));
    return 2;
  }

  const plan = checked.plan;
  let report: PlanReport;
  let publicReport: DailyReport | undefined;
  try {
    report = await cli.check(plan);
    if (!isReportDate(report.checkedAt) || report.results.length !== plan.assumptions.length ||
        report.results.some((result, index) =>
          result.assumptionId !== plan.assumptions[index].id || !isStatus(result.status))) {
      throw new Error("Unexpected engine report");
    }
    const daily = readDailyReport({
      version: 1, checkedAt: report.checkedAt, results: report.results.map(({ status }) => status),
    });
    if (!daily || "failed" in daily) throw new Error("Invalid daily report");
    publicReport = daily;
  } catch {
    cli.warn("FactLock couldn't finish the checks");
    return 3;
  }

  const unchecked = publicReport.results.filter((status) => status === "unchecked").length;
  if (format === "--json") {
    cli.print(JSON.stringify(publicReport));
  } else {
    cli.print(`FactLock — ${terminalText(plan.name)} (${publicReport.checkedAt})`);
    for (const [index, assumption] of plan.assumptions.entries()) {
      const result = report.results[index];
      const found = detail(result, assumption.limit);
      cli.print(`- ${labels[result.status]}: ${terminalText(assumption.statement)}${found}`);
    }
    printAffected(plan, report.affected, cli.print);
  }
  if (unchecked) cli.warn(`Warning: ${unchecked} assumption(s) couldn't be checked`);
  return publicReport.results.includes("broken") ? 1 : 0;
}

/** Why there is no answer, or what was observed. */
function detail({ status, actual, unit, reason }: CheckResult, limit: Limit): string {
  if (status === "unchecked") return reason ? ` (${terminalText(reason)})` : "";
  const observed = actualText(actual, limit.value);
  if (!observed) return "";
  const measure = unit ? ` ${terminalText(unit)}` : "";
  return ` (observed ${observed}${measure}, expected ${limit.op} ${limit.value})`;
}

function actualText(value: Value | undefined, limit: Value): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(shown(value, limit));
  if (typeof value === "boolean" || value === "ACTIVE" || value === "INACTIVE") return String(value);
}

/** At most 2 decimals, unless rounding would move the value onto or across its limit. */
function shown(value: number, limit: Value): number {
  const rounded = Number(value.toFixed(2));
  const sameSide = typeof limit === "number" && Math.sign(rounded - limit) === Math.sign(value - limit);
  return sameSide ? rounded : value;
}

function printAffected(plan: Plan, affected: Affected[], print: Cli["print"]): void {
  if (!affected.length) return;
  const names = new Map(plan.parts.map(({ id, name }) => [id, name]));
  const statements = new Map(plan.assumptions.map(({ id, statement }) => [id, statement]));
  print("Affected parts:");
  for (const { partId, because } of affected) {
    const causes = because.map((id) => terminalText(statements.get(id) ?? id)).join("; ");
    print(`- ${terminalText(names.get(partId) ?? partId)}: because of ${causes}`);
  }
}

function terminalText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ");
}

if (import.meta.main) {
  process.exitCode = await runCli(process.argv.slice(2), {
    check: runPlan,
    print: (line) => console.log(line),
    warn: (line) => console.error(line),
  });
}
