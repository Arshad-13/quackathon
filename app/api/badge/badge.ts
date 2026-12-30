import { REPORT_FILE, REPORT_MAX_BYTES, STALE_MS, readDailyReport } from "./report.ts";

const DEFAULT_REPOSITORY = "Arshad-13/quackathon";
const REPOSITORY = /^[a-z\d](?:[a-z\d-]{0,38})\/[a-z\d_.-]{1,100}$/i;
const GITHUB_RAW = "https://raw.githubusercontent.com";
const COLORS = { good: "#16724c", warning: "#8a5600", bad: "#b32236", neutral: "#515d6a" };

export async function badgeResponse(
  requestFetch: typeof fetch = fetch,
  repository = process.env.FACTLOCK_BADGE_REPOSITORY ?? DEFAULT_REPOSITORY,
  now = Date.now,
): Promise<Response> {
  if (!REPOSITORY.test(repository) || /\/\.{1,2}$/.test(repository)) return badge("Report unavailable");
  let response: Response;
  let value: unknown;
  try {
    response = await requestFetch(`${GITHUB_RAW}/${repository}/main/${REPORT_FILE}`, {
      signal: AbortSignal.timeout(5_000),
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return badge(response.status === 404 ? "No report yet" : "Report unavailable");
    }
    const text = await readReportBody(response);
    try {
      value = JSON.parse(text);
    } catch {
      return badge("Invalid report");
    }
  } catch {
    return badge("Report unavailable");
  }

  const report = readDailyReport(value);
  if (!report) return badge("Invalid report");
  const time = now();
  const age = time - Date.parse(report.checkedAt);
  if (age < 0) return badge("Invalid report");
  const date = `Checked ${report.checkedAt.slice(0, 10)} UTC`;
  if (age > STALE_MS) return badge("Stale report", date);
  const holds = report.results.filter((status) => status === "holds").length;
  const broken = report.results.filter((status) => status === "broken").length;
  const atRisk = report.results.filter((status) => status === "at_risk").length;
  const unchecked = report.results.filter((status) => status === "unchecked").length;
  const summary = [
    `${holds} of ${report.results.length} hold`,
    ...(broken ? [`${broken} broken`] : []),
    ...(atRisk ? [`${atRisk} at risk`] : []),
    ...(unchecked ? [`${unchecked} unchecked`] : []),
  ].join(" | ");
  const color = broken ? COLORS.bad : atRisk || unchecked ? COLORS.warning : COLORS.good;
  const cacheSeconds = Math.max(0, Math.min(60, Math.floor((STALE_MS - age) / 1000)));
  return badge(summary, date, color, cacheSeconds);
}

async function readReportBody(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  let complete = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > REPORT_MAX_BYTES) throw new Error("Report too large");
      text += decoder.decode(value, { stream: true });
    }
    complete = true;
    return text + decoder.decode();
  } finally {
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function badge(summary: string, date?: string, color = COLORS.neutral, cacheSeconds = 0): Response {
  // All text comes from literals, validated dates and integer counts.
  const title = `FactLock: ${summary}${date ? `, ${date}` : ""}`;
  const width = Math.max(160, (`FactLock: ${summary}`).length * 7 + 24);
  const height = date ? 42 : 24;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-labelledby="title">
<title id="title">${title}</title>
<rect width="${width}" height="${height}" rx="5" fill="${color}"/>
<g fill="#fff" font-family="Verdana, sans-serif" text-anchor="middle" font-size="11">
<text x="${width / 2}" y="16">FactLock: ${summary}</text>
${date ? `<text x="${width / 2}" y="32">${date}</text>` : ""}
</g></svg>`;
  return new Response(svg, { headers: {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Cache-Control": cacheSeconds ? `public, max-age=${cacheSeconds}` : "no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
