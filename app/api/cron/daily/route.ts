import { createCronHandler } from "../../../../src/accounts/cron.ts";
import { accountsConfig } from "../../../../src/accounts/config.ts";
import { discordNotifications } from "../../../../src/accounts/discord.ts";
import { accountServices } from "../../../../src/accounts/services.ts";
import { safeReport } from "../../../../src/server/check.ts";

export const runtime = "nodejs";
export const maxDuration = 300;

const handle = createCronHandler({
  secret: () => process.env.CRON_SECRET,
  services: accountServices,
  run: safeReport,
  discord: discordNotifications(process.env, accountsConfig(process.env)?.baseURL),
});

export async function GET(request: Request): Promise<Response> {
  return handle(request);
}
