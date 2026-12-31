export const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

export const FAILED = "Accounts are not working right now. Try again in a moment";
export const OFF = "Accounts are not set up on this site";

export function answer(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return Response.json(body, { status, headers: { ...privateHeaders, ...headers } });
}

export function refuse(status: number, error: string, headers: HeadersInit = {}): Response {
  return answer({ error }, status, headers);
}

/** A thrown database or provider error can name servers and keys, so it is never logged or returned. */
export async function safely(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch {
    return refuse(503, FAILED);
  }
}
