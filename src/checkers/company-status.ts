import { CheckProblem, type Checker, type Tools } from "../types.ts";
import { cleanText, isObject } from "./place.ts";

const ROUTE = "gleif:get:/lei-records";
const PAGE_SIZE = 5;
// Real names need up to 6 pages ("Wipro Limited"). A word like "Bank" matches thousands and would use up our
// shared request limit.
const MAX_PAGES = 8;
const NAME_PROBLEM = "Enter the company's full legal name";
const UNREADABLE = "GLEIF did not provide a complete, readable company search";
// Issued by mistake, or a second record of the same company.
const CANCELLED = new Set<unknown>(["ANNULLED", "DUPLICATE"]);

/** GLEIF reads a comma in the filter as "or", so the search goes without them. */
const searchName = (name: string) => cleanText(name.replaceAll(",", " "));

export const companyStatus: Checker = {
  type: "company_status",
  label: "Company registration",
  fields: [
    { name: "name", label: "Full legal name", example: "Infosys Limited" },
  ],
  limit: { kind: "fixed", label: "It is an active registered company", limit: { op: "=", value: "ACTIVE" } },
  validate(input) {
    if (!searchName(input.name ?? "")) return NAME_PROBLEM;
    return undefined;
  },
  async read(input, tools) {
    const name = cleanText(input.name ?? "");
    if (!searchName(name)) throw new CheckProblem(NAME_PROBLEM);
    const { legalName, status, jurisdiction: jurisdictionCode, id, registration } = await findCompany(name, tools);
    if (status !== "ACTIVE" && status !== "INACTIVE")
      throw new CheckProblem("GLEIF does not report whether this legal entity is active");
    const jurisdiction = typeof jurisdictionCode === "string" && /^[A-Z]{2}(?:-[A-Z0-9]+)?$/.test(jurisdictionCode)
      ? `, ${jurisdictionCode}` : "";
    const leiStatus = isObject(registration) && typeof registration.status === "string" && /^[A-Z_]+$/.test(registration.status)
      ? `; LEI registration: ${registration.status}` : "";
    return {
      actual: status,
      source: { name: "GLEIF", url: `https://api.gleif.org/api/v1/lei-records/${id}` },
      matched: `${legalName} (LEI ${id}${jurisdiction}${leiStatus})`,
    };
  },
};

async function findCompany(name: string, tools: Tools) {
  const normalizedName = name.toLowerCase();
  const seen = new Set<string>();
  let match;
  let total: number | undefined;
  let lastPage = 1;
  for (let page = 1; page <= lastPage; page++) {
    const answer = await tools.use({
      need: "legal entity status by registered company name",
      accept: (routeId) => routeId === ROUTE,
      backupRouteIds: [ROUTE],
      request: { query: {
        "filter[entity.legalName]": searchName(name),
        "page[size]": String(PAGE_SIZE),
        ...(page > 1 && { "page[number]": String(page) }),
      } },
    });
    if (!isObject(answer) || "errors" in answer || !Array.isArray(answer.data) ||
        !isObject(answer.meta) || !isObject(answer.meta.pagination))
      throw new CheckProblem(UNREADABLE);

    const pagination = answer.meta.pagination;
    const count = pagination.total;
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 ||
        (total !== undefined && count !== total) || pagination.currentPage !== page ||
        pagination.perPage !== PAGE_SIZE)
      throw new CheckProblem(UNREADABLE);
    total = count;
    lastPage = Math.max(1, Math.ceil(count / PAGE_SIZE));
    if (pagination.lastPage !== lastPage || answer.data.length !== Math.min(PAGE_SIZE, count - (page - 1) * PAGE_SIZE))
      throw new CheckProblem(UNREADABLE);
    if (lastPage > MAX_PAGES)
      throw new CheckProblem("Too many companies match this name. Enter the full legal name");

    for (const record of answer.data) {
      if (!isObject(record) || typeof record.id !== "string" || !/^[A-Z0-9]{20}$/.test(record.id) ||
          seen.has(record.id) || !isObject(record.attributes) || record.attributes.lei !== record.id)
        throw new CheckProblem(UNREADABLE);
      seen.add(record.id);
      const { entity, registration } = record.attributes;
      if (!isObject(entity) || !isObject(entity.legalName) ||
          typeof entity.legalName.name !== "string" || !entity.legalName.name.trim())
        throw new CheckProblem(UNREADABLE);
      const legalName = cleanText(entity.legalName.name);
      if (legalName.toLowerCase() !== normalizedName) continue;
      if (isObject(registration) && CANCELLED.has(registration.status)) continue;
      if (match) throw new CheckProblem("GLEIF lists more than one legal entity with this exact name");
      match = { id: record.id, legalName, status: entity.status, jurisdiction: entity.jurisdiction, registration };
    }
  }
  if (!match) throw new CheckProblem("GLEIF has no legal entity with this exact name");
  return match;
}
