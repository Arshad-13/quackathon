/** Calls the live router: a working chain, a fallback, and each common failure. */
import { loadKey } from "../src/key.ts";
import { Router, RouterError, type CallRequest } from "../src/router.ts";

const router = new Router({
  apiKey: loadKey(),
  onEvent: (e) => console.log(`  ${e.outcome.padEnd(6)} ${e.label} #${e.attempt} ${e.ms}ms ${e.message ?? ""}`),
});

async function show(title: string, run: () => Promise<unknown>) {
  try {
    console.log(`${title}: OK ${JSON.stringify(await run()).slice(0, 160)}`);
  } catch (error) {
    if (!(error instanceof RouterError)) throw error;
    console.log(`${title}: ${error.kind} | ${error.message.slice(0, 160)}`);
  }
}
const status = (request: CallRequest) => async () => (await router.call(request)).status;
const release = "github:get:/repos/{owner}/{repo}/releases/latest";
const find = "maintained alternatives to the npm request package";

await Promise.all([
  show("chain", async () => {
    const found = await router.call<{ results: { latitude: number; longitude: number }[] }>({
      routeId: "open-meteo-geocoding:get:/v1/search",
      query: { name: "Tokyo", count: "1" },
    });
    const [place] = found.body.results;
    const query = { latitude: `${place.latitude}`, longitude: `${place.longitude}`, current: "temperature_2m" };
    return (await router.call({ routeId: "open-meteo:get:/v1/forecast", query })).status;
  }),
  show("fallback", async () => {
    const result = await router.callFirst([
      { routeId: "exa:post:/no-such-route", body: { query: find }, idempotent: true },
      { routeId: "tavily:post:/search", body: { query: find, max_results: 2 }, idempotent: true },
    ]);
    return { answeredBy: result.routeId, skipped: result.skipped.map((error) => error.kind) };
  }),
  show("discover", async () => Object.keys(await router.search("check a package for vulnerabilities"))),
  show("missing input", status({ routeId: "open-meteo:get:/v1/forecast" })),
  show("missing path input", status({ routeId: release, pathParams: { owner: "expressjs" } })),
  show("not found", status({ routeId: release, pathParams: { owner: "expressjs", repo: "no-such-repo-zz" } })),
  show("not connected", status({ routeId: "notion:get:/v1/users" })),
]);
