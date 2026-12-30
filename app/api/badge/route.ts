import { badgeResponse } from "./badge.ts";

export async function GET(): Promise<Response> {
  return badgeResponse();
}
