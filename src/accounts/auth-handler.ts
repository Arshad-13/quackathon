import { acceptsJson, readText, RequestProblem } from "../server/check-request.ts";
import { FAILED, OFF, privateHeaders, refuse, safely } from "./http.ts";
import type { Services } from "./services.ts";

const MAX_BODY_BYTES = 8 * 1024;
const MAX_QUERY_LENGTH = 4096;
const MAX_URL_FIELD = 1000;

// Everything our pages and the providers use. Better Auth has many more addresses, and none of them are served.
const SERVED = new Set([
  "POST /api/auth/sign-in/social",
  "GET /api/auth/callback/github",
  "GET /api/auth/callback/google",
  "POST /api/auth/sign-out",
  "POST /api/auth/delete-user",
  "GET /api/auth/error",
]);

/** Better Auth's addresses, with our limits and headers and without its error details. */
export function createAuthHandler(services: () => Services | undefined) {
  return (request: Request) =>
    safely(async () => {
      const found = services();
      if (!found) return refuse(503, OFF);
      const { pathname, search } = new URL(request.url);
      if (!SERVED.has(`${request.method} ${pathname}`)) return refuse(404, "Not found");
      if (search.length > MAX_QUERY_LENGTH) return refuse(414, "That address is too long");

      let allowed = request;
      try {
        if (request.method === "POST") allowed = await rebuilt(request, pathname.endsWith("/sign-in/social"));
      } catch (error) {
        if (!(error instanceof RequestProblem)) throw error;
        return refuse(error.status, error.status === 413 ? "That request is too large" : "That request can't be read");
      }

      const response = await found.auth.handler(allowed);
      if (response.status >= 500) return refuse(503, FAILED);
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(privateHeaders)) headers.set(name, value);
      return new Response(response.body, { status: response.status, headers });
    });
}

/**
 * The same request with a small body holding only what we use. Better Auth would keep anything else sent
 * with a sign-in in the database, for anyone who asks.
 */
async function rebuilt(request: Request, signIn: boolean): Promise<Request> {
  const text = await readText(request, MAX_BODY_BYTES);
  // Signing out and deleting need no fields, so none are passed on.
  let body = text && "{}";
  if (signIn) {
    if (!acceptsJson(request.headers)) throw new RequestProblem(415, "");
    body = JSON.stringify(signInFields(text));
  }
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  return new Request(request.url, { method: "POST", headers, ...(body && { body }) });
}

function signInFields(text: string) {
  let value: any;
  try {
    value = JSON.parse(text);
  } catch {
    throw new RequestProblem(400, "");
  }
  const { provider, callbackURL, errorCallbackURL, disableRedirect } = value ?? {};
  for (const field of [provider, callbackURL, errorCallbackURL])
    if (field !== undefined && (typeof field !== "string" || field.length > MAX_URL_FIELD))
      throw new RequestProblem(400, "");
  return { provider, callbackURL, errorCallbackURL, disableRedirect: disableRedirect === true || undefined };
}
