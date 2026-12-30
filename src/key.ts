import { execFileSync } from "node:child_process";

/** The Produck key from the environment or, for Windows apps that miss it, from where setx saved it. */
export function loadKey(): string {
  const key = process.env.PRODUCK_API_KEY?.trim() || savedByWindows();
  if (!key) throw new Error("PRODUCK_API_KEY is not set. Get a key at https://agentic.tryproduck.com/quickstart");
  return key;
}

function savedByWindows(): string | undefined {
  if (process.platform !== "win32") return undefined;
  try {
    const args = ["query", "HKCU\\Environment", "/v", "PRODUCK_API_KEY"];
    const output = execFileSync("reg", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return output.match(/REG_(?:EXPAND_)?SZ\s+(\S+)/)?.[1];
  } catch {
    return undefined; // not saved
  }
}
