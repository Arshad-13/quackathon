import { CheckProblem, type Checker } from "../types.ts";

const ROUTE = "openalex:get:/works";

type Work = Record<string, unknown>;

const isObject = (value: unknown): value is Work =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** People paste links and "doi:" prefixes. DOIs ignore letter case. */
const cleanDoi = (value: string | undefined) =>
  (value ?? "")
    .trim()
    .replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:)/i, "")
    .trim()
    .toLowerCase();

export const paperStatus: Checker = {
  type: "paper_status",
  label: "Research paper",
  fields: [
    { name: "doi", label: "DOI", example: "10.1038/nature14539" },
  ],
  limit: { kind: "fixed", label: "It has not been retracted", limit: { op: "=", value: false } },
  validate(input) {
    const doi = cleanDoi(input.doi);
    // In an OpenAlex filter these mean "and" and "or", so they would change the question.
    if (/[,|]/.test(doi)) return 'Enter one DOI. We can\'t look up a DOI that contains "," or "|"';
    if (!/^10\.\d{4,9}(\.\d+)*\/\S+$/.test(doi)) return "Enter a DOI, such as 10.1038/nature14539";
    return undefined;
  },
  async read(input, tools) {
    const doi = cleanDoi(input.doi);
    const answer = await tools.use({
      need: "retraction status of a scholarly paper",
      accept: (routeId) => routeId === ROUTE,
      backupRouteIds: [ROUTE],
      request: { query: { filter: `doi:${doi}`, select: "id,doi,title,publication_year,is_retracted" } },
    });
    const matches = findWorks(answer, doi);
    if (matches.some((work) => typeof work.is_retracted !== "boolean"))
      throw new CheckProblem("OpenAlex doesn't say whether this paper is retracted");
    // Any retracted record counts, and it is the one to show.
    const retracted = matches.find((work) => work.is_retracted === true);
    const work = retracted ?? matches[0];
    const url = typeof work.id === "string" && work.id.startsWith("https://openalex.org/") ? work.id : undefined;
    return {
      actual: retracted !== undefined,
      source: { name: "OpenAlex", url: url ?? "https://openalex.org" },
      matched: describeWork(work, doi),
    };
  },
};

/** Only records that carry the DOI we asked about. There is at least one. */
function findWorks(answer: unknown, doi: string): Work[] {
  const results = isObject(answer) ? answer.results : undefined;
  if (!Array.isArray(results)) throw new CheckProblem("OpenAlex sent an answer we couldn't read");
  const matches = results
    .filter(isObject)
    .filter((work) => typeof work.doi === "string" && cleanDoi(work.doi) === doi);
  if (matches.length === 0) throw new CheckProblem("OpenAlex has no paper with this DOI");
  return matches;
}

function describeWork({ title, publication_year: year }: Work, doi: string): string {
  const name = typeof title === "string" && title.trim() ? title.trim() : `Paper with DOI ${doi}`;
  return typeof year === "number" ? `${name} (${year})` : name;
}
