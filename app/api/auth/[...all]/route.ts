import { createAuthHandler } from "../../../../src/accounts/auth-handler.ts";
import { accountServices } from "../../../../src/accounts/services.ts";

export const runtime = "nodejs";

const handle = createAuthHandler(accountServices);

export async function GET(request: Request): Promise<Response> {
  return handle(request);
}

export async function POST(request: Request): Promise<Response> {
  return handle(request);
}
