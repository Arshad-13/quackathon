import { FAILED, OFF, privateHeaders, refuse, safely } from "./http.ts";
import type { Services } from "./services.ts";

/** Better Auth's addresses, with our headers and without its error details. */
export function createAuthHandler(services: () => Services | undefined) {
  return (request: Request) =>
    safely(async () => {
      const found = services();
      if (!found) return refuse(503, OFF);
      const response = await found.auth.handler(request);
      if (response.status >= 500) return refuse(503, FAILED);
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(privateHeaders)) headers.set(name, value);
      return new Response(response.body, { status: response.status, headers });
    });
}
