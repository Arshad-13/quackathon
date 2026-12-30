/** Client for the Produck MCP router: retries, typed errors, fallbacks and a call log. */

const ROUTER_URL = "https://agentic.tryproduck.com/mcp";
const RETRY_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

export type ErrorKind =
  | "auth" // the router rejected our Produck key
  | "connect_required" // the service needs its own key in Produck Connections
  | "rate_limited"
  | "not_found"
  | "bad_request"
  | "upstream" // the service failed
  | "network" // timeout or no connection
  | "router"; // the router failed, or answered in a shape we don't know

export type CallRequest = {
  routeId: string;
  pathParams?: Record<string, string>;
  query?: Record<string, string | string[]>;
  headers?: Record<string, string>;
  body?: unknown;
  /** Safe to repeat. Defaults to true for GET; set it for read-only POSTs such as web search. */
  idempotent?: boolean;
};

export type CallResult<T = unknown> = {
  routeId: string;
  status: number;
  body: T;
  truncated: boolean;
  attempts: number;
};

export type RouterEvent = {
  label: string;
  attempt: number;
  ms: number;
  outcome: "ok" | "retry" | "failed";
  kind?: ErrorKind;
  message?: string;
};

export type CallOptions = {
  /** Hears about each attempt of this call only. */
  onEvent?: (event: RouterEvent) => void;
  /** Stops the call, and any retries. */
  signal?: AbortSignal;
};

export type FoundRoute = { routeId: string; service: string };

export class RouterError extends Error {
  kind: ErrorKind;
  label: string;
  status: number | undefined;
  retryable: boolean;
  retryAfterMs: number | undefined;
  attempts = 1;
  constructor(
    kind: ErrorKind,
    label: string,
    message: string,
    options: { status?: number; retryable?: boolean; retryAfterMs?: number } = {},
  ) {
    super(message);
    this.name = "RouterError";
    this.kind = kind;
    this.label = label;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
    this.retryAfterMs = options.retryAfterMs;
  }
}

export type RouterOptions = {
  apiKey: string;
  url?: string;
  maxAttempts?: number;
  timeoutMs?: number;
  onEvent?: (event: RouterEvent) => void;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export class Router {
  #apiKey: string;
  #url: string;
  #maxAttempts: number;
  #timeoutMs: number;
  #onEvent: (event: RouterEvent) => void;
  #fetch: typeof fetch;
  #sleep: (ms: number) => Promise<void>;
  #nextId = 1;

  constructor(options: RouterOptions) {
    if (!options.apiKey) throw new Error("PRODUCK_API_KEY is not set");
    this.#apiKey = options.apiKey;
    this.#url = options.url ?? ROUTER_URL;
    this.#maxAttempts = options.maxAttempts ?? 3;
    this.#timeoutMs = options.timeoutMs ?? 20_000;
    this.#onEvent = options.onEvent ?? (() => {});
    this.#fetch = options.fetch ?? fetch;
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** Find services for a task or, with a provider, the matching routes of that service. */
  async search(query: string, options: { provider?: string; limit?: 3 | 4 | 5 } = {}): Promise<Json> {
    const args = JSON.stringify({ limit: 5, ...options });
    const code = `async () => produck.search(${JSON.stringify(query)}, ${args})`;
    const label = `search:${options.provider ?? "services"}`;
    return this.#withRetries(label, true, {}, async () => {
      const result = await this.#tool("search", code, label);
      if (!isObject(result)) throw new RouterError("router", label, "Search returned no result");
      return result;
    });
  }

  /** Describe a need in words and get the routes we can use for it, best service first. */
  async findRoutes(need: string, options: CallOptions = {}): Promise<FoundRoute[]> {
    const code = `async () => {
      const need = ${JSON.stringify(need)};
      const { providers } = await produck.search(need, { limit: 5 });
      const lists = await Promise.all(providers.map(async ({ id }) => {
        const { candidates } = await produck.search(need, { provider: id, limit: 5 });
        return (candidates ?? [])
          .filter((route) => route.auth_status !== "connect_required")
          .map((route) => ({ routeId: route.routeId, service: id }));
      }));
      return lists.flat();
    }`;
    const label = "search:routes";
    return this.#withRetries(label, true, options, async () => {
      const result = await this.#tool("search", code, label, options.signal);
      if (!Array.isArray(result)) throw new RouterError("router", label, "Search returned no routes");
      return result.filter((item): item is FoundRoute => isObject(item) && typeof item.routeId === "string");
    });
  }

  /** Call one API route. Throws a RouterError unless the service answered 2xx. */
  async call<T = unknown>(request: CallRequest, options: CallOptions = {}): Promise<CallResult<T>> {
    const { routeId } = request;
    const payload = {
      route_id: routeId,
      path_params: request.pathParams,
      query: request.query,
      headers: request.headers,
      body: request.body,
    };
    const code = `async () => produck.call(${JSON.stringify(payload)})`;
    const repeatable = request.idempotent ?? /^[^:]+:get:/.test(routeId);
    let attempts = 0;
    return this.#withRetries(routeId, repeatable, options, async () => {
      attempts += 1;
      const answer = await this.#tool("execute", code, routeId, options.signal);
      // Without a status, the router stopped the call before it reached the service.
      if (!isObject(answer) || typeof answer.status !== "number") throw refusal(routeId, answer);
      if (answer.status < 200 || answer.status > 299) throw serviceError(routeId, answer);
      return {
        routeId,
        status: answer.status,
        body: answer.body as T,
        truncated: answer.body_truncated === true,
        attempts,
      };
    });
  }

  /** Try interchangeable sources in order. Reports the ones that failed before one worked. */
  async callFirst<T = unknown>(
    requests: CallRequest[],
  ): Promise<CallResult<T> & { skipped: RouterError[] }> {
    const skipped: RouterError[] = [];
    for (const request of requests) {
      try {
        return { ...(await this.call<T>(request)), skipped };
      } catch (error) {
        // Our own key being rejected fails every source alike.
        if (!(error instanceof RouterError) || error.kind === "auth") throw error;
        skipped.push(error);
      }
    }
    const reasons = skipped.map((error) => `${error.label} (${error.kind})`).join(", ");
    throw new RouterError("upstream", "callFirst", `Every source failed: ${reasons || "none given"}`);
  }

  async #withRetries<T>(
    label: string,
    repeatable: boolean,
    { onEvent, signal }: CallOptions,
    run: () => Promise<T>,
  ): Promise<T> {
    const report = (event: RouterEvent) => {
      this.#onEvent(event);
      onEvent?.(event);
    };
    for (let attempt = 1; ; attempt += 1) {
      const started = Date.now();
      try {
        const value = await run();
        report({ label, attempt, ms: Date.now() - started, outcome: "ok" });
        return value;
      } catch (caught) {
        const error =
          caught instanceof RouterError ? caught : new RouterError("router", label, String(caught));
        error.attempts = attempt;
        const again = attempt < this.#maxAttempts && error.retryable && repeatable && !signal?.aborted;
        report({
          label,
          attempt,
          ms: Date.now() - started,
          outcome: again ? "retry" : "failed",
          kind: error.kind,
          message: error.message,
        });
        if (!again) throw error;
        const backoff = 400 * 2 ** (attempt - 1) * (0.75 + Math.random() / 2);
        await this.#sleep(Math.min(error.retryAfterMs ?? backoff, 10_000));
        if (signal?.aborted) throw error;
      }
    }
  }

  async #tool(
    name: "search" | "execute",
    code: string,
    label: string,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const timeout = AbortSignal.timeout(this.#timeoutMs);
    let response: Response;
    let text: string;
    try {
      response = await this.#fetch(this.#url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${this.#apiKey}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: this.#nextId++,
          method: "tools/call",
          params: { name, arguments: { code } },
        }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      text = await response.text();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new RouterError("network", label, `Router unreachable: ${reason}`, { retryable: true });
    }
    const { status } = response;
    if (status === 401) {
      // A rejected key gets a plain error; an unconnected service gets a JSON-RPC one.
      if (/"jsonrpc"/.test(text))
        throw new RouterError("connect_required", label, "Service is not connected in Produck", { status });
      throw new RouterError("auth", label, "Router rejected the API key", { status });
    }
    if (!response.ok)
      throw new RouterError(status === 429 ? "rate_limited" : "router", label, `Router answered ${status}`, {
        status,
        retryable: RETRY_STATUSES.has(status),
        retryAfterMs: retryAfterMs(response.headers.get("retry-after")),
      });
    const output = toolOutput(text);
    if (!output) throw new RouterError("router", label, "Router sent an unreadable answer");
    if (output.error) throw new RouterError("router", label, describe(output.error));
    return output.result;
  }
}

function toolOutput(text: string): Json | undefined {
  try {
    const message: unknown = JSON.parse(text);
    if (!isObject(message)) return undefined;
    if (isObject(message.error)) return { error: message.error.message ?? "Unknown router error" };
    const { result } = message;
    return isObject(result) && isObject(result.structuredContent) ? result.structuredContent : undefined;
  } catch {
    return undefined;
  }
}

function refusal(routeId: string, answer: unknown): RouterError {
  const code = isObject(answer) ? answer.error : undefined;
  if (code === "route_not_found") return new RouterError("not_found", routeId, "No such route");
  if (isObject(answer) && code === "preflight_failed") {
    const problems = Array.isArray(answer.errors) ? answer.errors.filter(isObject) : [];
    const fields = problems.map((item) => `${item.field} ${item.problem}`).join(", ");
    return new RouterError("bad_request", routeId, `Invalid input: ${fields || "no details"}`);
  }
  return new RouterError("router", routeId, `No status in answer: ${describe(answer)}`);
}

function serviceError(routeId: string, answer: Json): RouterError {
  const status = answer.status as number;
  const text = describe(answer.body);
  // GitHub reports an exhausted limit as 403.
  const limited = status === 429 || (status === 403 && /rate limit/i.test(text));
  const headers = isObject(answer.headers) ? answer.headers : {};
  const kind: ErrorKind = limited
    ? "rate_limited"
    : status === 401 || status === 403
      ? "connect_required"
      : status === 404
        ? "not_found"
        : status < 500
          ? "bad_request"
          : "upstream";
  return new RouterError(kind, routeId, `${status}: ${text}`, {
    status,
    retryable: RETRY_STATUSES.has(status),
    retryAfterMs: retryAfterMs(headers["retry-after"]),
  });
}

function retryAfterMs(value: unknown): number | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

function describe(value: unknown): string {
  if (isObject(value)) {
    for (const key of ["message", "error", "reason", "detail"])
      if (typeof value[key] === "string") return value[key].slice(0, 300);
  }
  return (typeof value === "string" ? value : (JSON.stringify(value) ?? "nothing")).slice(0, 300);
}
