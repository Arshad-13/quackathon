import { readFile } from "node:fs/promises";
import { runPlan } from "./engine/index.ts";
import { readPlanFile } from "./plan/file.ts";
import type { Plan, PlanReport, Status, Value } from "./types.ts";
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
  } catch {
    cli.warn("Couldn't read the plan file as UTF-8");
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
    publicReport = readDailyReport({
      version: 1, checkedAt: report.checkedAt, results: report.results.map(({ status }) => status),
    });
    if (!publicReport) throw new Error("Invalid daily report");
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
      const { status, actual } = report.results[index];
      const observed = actualText(actual);
      const limit = `${assumption.limit.op} ${assumption.limit.value}`;
      cli.print(`- ${labels[status]}: ${terminalText(assumption.statement)}${status !== "unchecked" && observed
        ? ` (observed ${observed}, expected ${limit})` : ""}`);
    }
  }
  if (unchecked) cli.warn(`Warning: ${unchecked} assumption(s) couldn't be checked`);
  return publicReport.results.includes("broken") ? 1 : 0;
}

function actualText(value: Value | undefined): string | undefined {
  if ((typeof value === "number" && Number.isFinite(value)) || typeof value === "boolean" ||
      value === "ACTIVE" || value === "INACTIVE") return String(value);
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
