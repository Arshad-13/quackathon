import { createCronHandler } from "../../../../src/accounts/cron.ts";
import { accountsConfig } from "../../../../src/accounts/config.ts";
import { discordNotifications } from "../../../../src/accounts/discord.ts";
import { discordCredentials } from "../../../../src/accounts/discord-credentials.ts";
import { accountServices } from "../../../../src/accounts/services.ts";
import { safeReport } from "../../../../src/server/check.ts";

export const runtime = "nodejs";
export const maxDuration = 300;

const baseURL = accountsConfig(process.env)?.baseURL;
const handle = createCronHandler({
  secret: () => process.env.CRON_SECRET,
  services: accountServices,
  run: safeReport,
  discord: discordNotifications(process.env, baseURL),
  personalDiscord: { credentials: discordCredentials(process.env.FACTLOCK_DISCORD_ENCRYPTION_KEY), baseURL },
});

export async function GET(request: Request): Promise<Response> {
  return handle(request);
}
