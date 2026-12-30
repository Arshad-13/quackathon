import { runPlan } from "../../../src/engine/index.ts";
import { loadKey } from "../../../src/key.ts";
import { createCheckHandler } from "../../../src/server/check-handler.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

let key: string | undefined;
let keyRead = false;
const handle = createCheckHandler(runPlan, {
  protectedKey() {
    if (!keyRead) {
      keyRead = true;
      try {
        key = loadKey();
      } catch {
        // The engine controls whether an absent key prevents checking.
      }
    }
    return key;
  },
});

export async function POST(request: Request): Promise<Response> {
  return handle(request);
}

export async function OPTIONS(request: Request): Promise<Response> {
  return handle(request);
}
