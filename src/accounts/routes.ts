import { handleCheck } from "../server/check.ts";
import { createAccountHandlers } from "./handlers.ts";
import { accountServices } from "./services.ts";

export const accountHandlers = createAccountHandlers({ services: accountServices, check: handleCheck });
