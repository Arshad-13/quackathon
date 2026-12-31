import type { Provider } from "./types.ts";

type Env = Readonly<Record<string, string | undefined>>;

// A shorter secret can be guessed, and it signs the cookies and encrypts the provider tokens.
const MIN_SECRET_LENGTH = 32;
type Credentials = { clientId: string; clientSecret: string };

export type AccountsConfig = {
  databaseUrl: string;
  secret: string;
  providers: Partial<Record<Provider, Credentials>>;
  baseURL: string;
  onVercel: boolean;
};

/** Undefined means accounts are off. */
export function accountsConfig(env: Env): AccountsConfig | undefined {
  const providers: AccountsConfig["providers"] = {};
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET)
    providers.github = { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET };
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)
    providers.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET };
  const secret = env.BETTER_AUTH_SECRET ?? "";
  if (!env.DATABASE_URL || secret.trim().length < MIN_SECRET_LENGTH || Object.keys(providers).length === 0)
    return undefined;
  return {
    databaseUrl: env.DATABASE_URL,
    secret,
    providers,
    baseURL: baseURL(env),
    onVercel: env.VERCEL === "1",
  };
}

/** Where the providers send people back to, so it is never taken from a request. */
function baseURL(env: Env): string {
  const onVercel = env.VERCEL === "1";
  if (onVercel && env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL)
    return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (env.BETTER_AUTH_URL) return env.BETTER_AUTH_URL;
  if (onVercel && env.VERCEL_URL) return `https://${env.VERCEL_URL}`;
  return `http://localhost:${env.PORT || 3000}`;
}
