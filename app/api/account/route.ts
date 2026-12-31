import { accountHandlers } from "../../../src/accounts/routes.ts";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  return accountHandlers.account(request);
}
