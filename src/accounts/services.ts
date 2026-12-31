import { createAuth, type Auth } from "./auth.ts";
import { accountsConfig } from "./config.ts";
import { createPool, type Db } from "./db.ts";
import type { Provider } from "./types.ts";

export type Services = { db: Db; auth: Auth; providers: Provider[] };

let made: Services | undefined;

/** Made on first use, so that nothing can fail at import or build time. Undefined when accounts are off. */
export function accountServices(): Services | undefined {
  if (made) return made;
  const config = accountsConfig(process.env);
  if (!config) return undefined;
  const pool = createPool(config.databaseUrl);
  made = {
    db: pool,
    auth: createAuth({ ...config, database: pool }),
    providers: Object.keys(config.providers) as Provider[],
  };
  return made;
}
