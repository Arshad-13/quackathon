import { discordSummary, discordWebhook } from "../src/accounts/discord.ts";
import { sampleReport } from "../src/samples/report.ts";
import type { PlanReport } from "../src/types.ts";

async function main(args: string[]) {
  const [sample, mode, extra] = args;
  if (sample !== "exchange-rate" || extra || (mode !== undefined && mode !== "--send")) {
    console.error("Usage: node --env-file=.env scripts/discord-test.ts exchange-rate [--send]");
    return 2;
  }
  const current = sampleReport;
  const previous: PlanReport = {
    ...current,
    results: current.results.map((result) => result.assumptionId === "dollar"
      ? { ...result, status: "holds", actual: 80 } : result),
  };
  const summary = discordSummary(current, previous, { test: true });
  if (!summary) return 1;
  if (!mode) {
    console.log(JSON.stringify(summary, null, 2));
    return 0;
  }
  const send = discordWebhook(process.env.FACTLOCK_DISCORD_WEBHOOK_URL);
  if (!send) {
    console.error("Set FACTLOCK_DISCORD_WEBHOOK_URL to a Discord incoming webhook URL.");
    return 2;
  }
  if (await send(summary)) {
    console.log("Discord accepted the sample notification.");
    return 0;
  }
  console.error("Discord delivery failed.");
  return 1;
}

process.exitCode = await main(process.argv.slice(2));
