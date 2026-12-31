import { handleCheck } from "../../../src/server/check.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  return handleCheck(request);
}

export async function OPTIONS(request: Request): Promise<Response> {
  return handleCheck(request);
}
