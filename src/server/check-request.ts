import { isIP } from "node:net";

export const MAX_BODY_BYTES = 32 * 1024;
const BODY_TIMEOUT_MS = 5_000;
const TOKEN = "[!#$%&'*+.^_`|~0-9a-z-]+";
const QUOTED = String.raw`"(?:[\t\x20-\x21\x23-\x5b\x5d-\x7e\x80-\xff]|\\[\t\x20-\x7e\x80-\xff])*"`;
const PARAMETER = new RegExp(`^\\s*;\\s*(${TOKEN})=(${TOKEN}|${QUOTED})`, "i");

export class RequestProblem extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function acceptsJson(headers: Headers): boolean {
  const encoding = headers.get("content-encoding");
  if (encoding && encoding.toLowerCase() !== "identity") return false;
  const contentType = headers.get("content-type") ?? "";
  const media = /^application\/json(?=\s*(?:;|$))/i.exec(contentType);
  if (!media) return false;

  let rest = contentType.slice(media[0].length).trimEnd();
  const seen = new Set<string>();
  while (rest) {
    const parameter = PARAMETER.exec(rest);
    if (!parameter) return false;
    const name = parameter[1].toLowerCase();
    if (seen.has(name)) return false;
    seen.add(name);
    const value = parameter[2];
    const decoded = value.startsWith('"') ? value.slice(1, -1).replace(/\\(.)/g, "$1") : value;
    if (name === "charset" && decoded.toLowerCase() !== "utf-8") return false;
    rest = rest.slice(parameter[0].length);
  }
  return true;
}

export function requestPolicy(env: Readonly<Record<string, string | undefined>>) {
  const onVercel = env.VERCEL === "1";
  const origins = new Set((env.FACTLOCK_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean));
  if (onVercel) {
    for (const hostname of [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL])
      if (hostname) origins.add(`https://${hostname}`);
  }
  const development = env.NODE_ENV === "development";

  return {
    allows(request: Request) {
      const origin = request.headers.get("origin");
      const site = request.headers.get("sec-fetch-site");
      if (!origin || origin === "null" || (site && site !== "same-origin")) return false;
      if (origins.has(origin)) return true;
      if (!development) return false;
      try {
        const caller = new URL(origin);
        const target = new URL(request.url);
        return caller.origin === origin && /^https?:$/.test(caller.protocol) &&
          ["localhost", "127.0.0.1", "[::1]"].includes(caller.hostname) &&
          caller.port === target.port;
      } catch {
        return false;
      }
    },
    visitor(request: Request) {
      const ip = onVercel ? request.headers.get("x-vercel-forwarded-for") : null;
      if (!ip || ip.includes("%") || !isIP(ip)) return "anonymous";
      return isIP(ip) === 6 ? ipv6Visitor(ip) : ip;
    },
  };
}

/** One connection usually owns a whole /64, so its first 64 bits are the visitor. */
function ipv6Visitor(ip: string): string {
  // The URL parser gives one spelling: hex groups only, with at most one "::" for a run of zeros.
  const [head, tail = ""] = new URL(`http://[${ip}]`).hostname.slice(1, -1).split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const groups = [...start, ...Array<string>(8 - start.length - end.length).fill("0"), ...end];
  // ::ffff:a.b.c.d is an IPv4 caller, not one of the many sharing the all-zero /64.
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    const bytes = groups.slice(6).flatMap((group) => {
      const value = parseInt(group, 16);
      return [value >> 8, value & 255];
    });
    return bytes.join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

export async function readJson(request: Request, timeoutMs = BODY_TIMEOUT_MS): Promise<unknown> {
  const text = await readText(request, MAX_BODY_BYTES, timeoutMs);
  if (!text.trim()) throw new RequestProblem(400, "Send a plan as JSON");
  try {
    return JSON.parse(text);
  } catch {
    throw new RequestProblem(400, "Send a valid UTF-8 JSON plan");
  }
}

/** The body as text, or "" when there is none. It stops reading at `maxBytes`, whatever the headers say. */
export async function readText(request: Request, maxBytes: number, timeoutMs = BODY_TIMEOUT_MS): Promise<string> {
  const length = request.headers.get("content-length");
  if (length !== null && !/^\d+$/.test(length)) throw new RequestProblem(400, "Invalid request length");
  if (length !== null && Number(length) > maxBytes) throw tooLarge();
  if (!request.body) return "";

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]);
  const onAbort = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener("abort", onAbort, { once: true });
  let bytes = 0;
  let text = "";
  let complete = false;
  try {
    signal.throwIfAborted();
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw tooLarge();
      text += decoder.decode(value, { stream: true });
    }
    complete = true;
    text += decoder.decode();
    return text;
  } catch (error) {
    if (error instanceof RequestProblem) throw error;
    if (signal.aborted) throw new RequestProblem(408, "The request body did not arrive in time");
    throw new RequestProblem(400, "Send a valid UTF-8 JSON plan");
  } finally {
    signal.removeEventListener("abort", onAbort);
    if (!complete) onAbort();
    reader.releaseLock();
  }
}

function tooLarge() {
  return new RequestProblem(413, "The plan request is too large (32 KiB maximum)");
}
