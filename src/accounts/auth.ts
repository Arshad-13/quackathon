import { betterAuth, type BetterAuthOptions } from "better-auth";
import type { AccountsConfig } from "./config.ts";

export type AuthInput = Pick<AccountsConfig, "secret" | "baseURL" | "providers" | "onVercel"> & {
  database: BetterAuthOptions["database"];
};

export function authOptions({ database, secret, baseURL, providers, onVercel }: AuthInput): BetterAuthOptions {
  // The address is used for rate limits in memory, but never saved.
  const nameless = async <T extends object>(session: T) => ({ data: { ...session, ipAddress: "", userAgent: "" } });
  // The ID token would be stored as plain text, and we never use it.
  const noIdToken = async <T extends object>(account: T) => ({ data: { ...account, idToken: null } });
  return {
    database,
    secret,
    baseURL,
    socialProviders: providers,
    // Where a failed sign-in lands when we can't tell which page it began on.
    onAPIError: { errorURL: "/plans" },
    account: { encryptOAuthTokens: true, accountLinking: { disableImplicitLinking: true } },
    user: { deleteUser: { enabled: true } },
    // These would hand provider tokens to the browser.
    disabledPaths: ["/get-access-token", "/refresh-token", "/account-info"],
    // Only Vercel's own header can be trusted. Elsewhere all visitors share one limit.
    advanced: { ipAddress: { ipAddressHeaders: onVercel ? ["x-vercel-forwarded-for"] : [] } },
    databaseHooks: {
      session: { create: { before: nameless }, update: { before: nameless } },
      account: { create: { before: noIdToken }, update: { before: noIdToken } },
    },
    telemetry: { enabled: false },
    // The library's messages can carry provider and database errors, so none are repeated.
    logger: { log: () => console.error("The sign-in library reported a problem") },
  };
}

export function createAuth(input: AuthInput, extra: Partial<BetterAuthOptions> = {}) {
  return betterAuth({ ...authOptions(input), ...extra });
}

export type Auth = ReturnType<typeof createAuth>;
