import { RouterError } from "../router.ts";
import { CheckProblem, type Checker, type Reading, type Tools } from "../types.ts";

const OSV_ROUTE = "osv:post:/v1/query";
const PAGE_ROUTE = "firecrawl:post:/scrape";

// What deps.dev calls each registry. The keys are OSV's spellings, which are also the field's options.
const SYSTEMS: Record<string, string> = {
  npm: "npm",
  PyPI: "pypi",
  "crates.io": "cargo",
  Go: "go",
  Maven: "maven",
  NuGet: "nuget",
};
const REGISTRIES = Object.keys(SYSTEMS);

type Package = { ecosystem: string; name: string; version: string };
/** What the deps.dev page says. `advisories` is missing when the page does not list them. */
type Listing = { exists: false } | { exists: true; advisories?: number };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const registry = (value: string | undefined) =>
  REGISTRIES.find((option) => option.toLowerCase() === (value ?? "").trim().toLowerCase());

export const packageSecurity: Checker = {
  type: "package_security",
  label: "Package security",
  fields: [
    { name: "ecosystem", label: "Package registry", example: "npm", options: REGISTRIES },
    { name: "name", label: "Package name", example: "lodash" },
    { name: "version", label: "Version", example: "4.17.21" },
  ],
  limit: { kind: "fixed", label: "It has no known vulnerabilities", limit: { op: "<=", value: 0 } },
  validate(input) {
    const name = (input.name ?? "").trim();
    const version = (input.version ?? "").trim();
    if (!registry(input.ecosystem)) return `Choose a package registry: ${REGISTRIES.join(", ")}`;
    if (!name || /\s/.test(name)) return "Enter the package name, without spaces";
    // A range or "latest" names many versions, and we can only vouch for one.
    if (!/^v?\d[^\s*^~<>=|,]*$/.test(version) || /\.x(\.|$)/i.test(version))
      return "Enter one exact version, such as 4.17.21";
    return undefined;
  },
  async read(input, tools) {
    const ecosystem = registry(input.ecosystem);
    if (!ecosystem) throw new CheckProblem("We don't know this package registry");
    const pkg: Package = {
      ecosystem,
      name: (input.name ?? "").trim(),
      version: (input.version ?? "").trim().replace(/^v/, ""),
    };
    // OSV gives the same empty answer for a safe package and a missing one, so we look it up as well.
    const [osv, page] = await Promise.allSettled([askOsv(pkg, tools), askDepsDev(pkg, tools)]);
    return judge(pkg, osv, page);
  },
};

/** Turns the two answers into one count, and refuses whenever 0 could be wrong. */
function judge(
  pkg: Package,
  osv: PromiseSettledResult<number>,
  page: PromiseSettledResult<Listing>,
): Reading {
  // A rejected Produck key is our problem, whichever step noticed it.
  for (const result of [osv, page])
    if (result.status === "rejected" && result.reason instanceof RouterError && result.reason.kind === "auth")
      throw result.reason;

  if (page.status === "rejected") {
    // Vulnerabilities prove that the package exists. Without them, nothing does.
    if (osv.status === "fulfilled" && osv.value > 0) return fromOsv(pkg, osv.value);
    throw new CheckProblem(`We couldn't confirm that ${pkg.ecosystem} has ${pkg.name} ${pkg.version}`);
  }
  if (!page.value.exists)
    throw new CheckProblem(`${pkg.ecosystem} has no package ${pkg.name} with version ${pkg.version}`);

  const { advisories } = page.value;
  if (osv.status === "rejected") {
    if (advisories === undefined) throw osv.reason;
    const path = [SYSTEMS[pkg.ecosystem], pkg.name, depsVersion(pkg)].map(encodeURIComponent).join("/");
    return reading(pkg, advisories, { name: "deps.dev", url: `https://deps.dev/${path}` });
  }
  if (osv.value === 0 && advisories)
    throw new CheckProblem("OSV and deps.dev disagree about whether this version has vulnerabilities");
  return fromOsv(pkg, osv.value);
}

async function askOsv({ ecosystem, name, version }: Package, tools: Tools): Promise<number> {
  const answer = await tools.use({
    need: "known vulnerabilities for a package version",
    accept: (routeId) => routeId === OSV_ROUTE,
    backupRouteIds: [OSV_ROUTE],
    request: { body: { package: { ecosystem, name }, version } },
  });
  const unreadable = new CheckProblem("OSV sent an answer we couldn't read");
  if (!isObject(answer)) throw unreadable;
  const vulns = answer.vulns === undefined ? [] : answer.vulns;
  if (!Array.isArray(vulns) || !vulns.every(isObject)) throw unreadable;
  const count = vulns.filter((entry) => !entry.withdrawn).length;
  // More pages may hold some, so an empty first page proves nothing.
  if (count === 0 && answer.next_page_token) throw unreadable;
  return count;
}

// deps.dev wants Go versions with a leading "v".
const depsVersion = ({ ecosystem, version }: Package) => (ecosystem === "Go" ? `v${version}` : version);

async function askDepsDev(pkg: Package, tools: Tools): Promise<Listing> {
  const system = SYSTEMS[pkg.ecosystem];
  const name = encodeURIComponent(pkg.name);
  const version = encodeURIComponent(depsVersion(pkg));
  const url = `https://api.deps.dev/v3/systems/${system}/packages/${name}/versions/${version}`;
  const answer = await tools.use({
    need: "read a web page",
    accept: (routeId) => routeId === PAGE_ROUTE,
    backupRouteIds: [PAGE_ROUTE],
    request: { body: { url, formats: ["rawHtml"], onlyMainContent: false } },
  });
  return readListing(answer);
}

function readListing(answer: unknown): Listing {
  const unreadable = new CheckProblem("The deps.dev page couldn't be read");
  const data = isObject(answer) ? answer.data : undefined;
  if (!isObject(data) || !isObject(data.metadata)) throw unreadable;
  if (data.metadata.statusCode === 404) return { exists: false };
  if (data.metadata.statusCode !== 200 || typeof data.rawHtml !== "string") throw unreadable;
  let details: unknown;
  try {
    details = JSON.parse(data.rawHtml);
  } catch {
    throw unreadable;
  }
  if (!isObject(details) || !isObject(details.versionKey)) throw unreadable;
  const { advisoryKeys } = details;
  return { exists: true, advisories: Array.isArray(advisoryKeys) ? advisoryKeys.length : undefined };
}

function fromOsv(pkg: Package, count: number): Reading {
  const query = `ecosystem=${encodeURIComponent(pkg.ecosystem)}&q=${encodeURIComponent(pkg.name)}`;
  return reading(pkg, count, { name: "OSV", url: `https://osv.dev/list?${query}` });
}

function reading(pkg: Package, count: number, source: Reading["source"]): Reading {
  return {
    actual: count,
    unit: count === 1 ? "known vulnerability" : "known vulnerabilities",
    source,
    matched: `${pkg.name} ${pkg.version} (${pkg.ecosystem})`,
  };
}
