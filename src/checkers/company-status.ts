import { CheckProblem, type Checker, type Tools } from "../types.ts";
import { cleanText, isObject } from "./place.ts";

const ROUTE = "gleif:get:/lei-records";
const PAGE_SIZE = 5;
const NAME_PROBLEM = "Enter the company's full legal name";
const UNREADABLE = "GLEIF did not provide a complete, readable company search";

export const companyStatus: Checker = {
  type: "company_status",
  label: "Company registration",
  fields: [
    { name: "name", label: "Full legal name", example: "Infosys Limited" },
  ],
  limit: { kind: "fixed", label: "It is an active registered company", limit: { op: "=", value: "ACTIVE" } },
  validate(input) {
    if (!input.name?.trim()) return NAME_PROBLEM;
    return undefined;
  },
  async read(input, tools) {
    const name = cleanText(input.name ?? "");
    if (!name) throw new CheckProblem(NAME_PROBLEM);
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
        "filter[entity.legalName]": name,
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
      if (match) throw new CheckProblem("GLEIF lists more than one legal entity with this exact name");
      match = { id: record.id, legalName, status: entity.status, jurisdiction: entity.jurisdiction, registration };
    }
  }
  if (!match) throw new CheckProblem("GLEIF has no legal entity with this exact name");
  return match;
}
