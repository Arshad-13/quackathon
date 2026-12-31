import { createCronHandler } from "../../../../src/accounts/cron.ts";
import { accountServices } from "../../../../src/accounts/services.ts";
import { safeReport } from "../../../../src/server/check.ts";

export const runtime = "nodejs";
export const maxDuration = 300;

const handle = createCronHandler({
  secret: () => process.env.CRON_SECRET,
  services: accountServices,
  run: safeReport,
});

export async function GET(request: Request): Promise<Response> {
  return handle(request);
}
