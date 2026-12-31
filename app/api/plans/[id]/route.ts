import { accountHandlers } from "../../../../src/accounts/routes.ts";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context): Promise<Response> {
  return accountHandlers.detail(request, (await params).id);
}

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  return accountHandlers.change(request, (await params).id);
}

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  return accountHandlers.remove(request, (await params).id);
}
