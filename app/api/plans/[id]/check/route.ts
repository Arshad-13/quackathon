import { accountHandlers } from "../../../../../src/accounts/routes.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return accountHandlers.check(request, (await params).id);
}
