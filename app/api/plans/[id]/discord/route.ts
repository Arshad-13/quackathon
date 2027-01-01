import { accountHandlers } from "../../../../../src/accounts/routes.ts";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

async function settings(request: Request, { params }: Context): Promise<Response> {
  return accountHandlers.discord(request, (await params).id);
}

export { settings as GET, settings as PATCH, settings as POST, settings as DELETE };
