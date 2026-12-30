import { rememberBadge } from "./badge.ts";

const badge = rememberBadge();

export async function GET(): Promise<Response> {
  return badge();
}
