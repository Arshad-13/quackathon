import assert from "node:assert/strict";
import { test } from "node:test";
import {
  draftDiffers,
  failureText,
  isReport,
  requestReport,
  reusableReport,
  storedReport,
} from "../../app/components/results/check.ts";
import { writePlanFile } from "../../src/plan/file.ts";
import { samplePlan } from "../../src/samples/plan.ts";
import { sampleReport } from "../../src/samples/report.ts";

const FAILED = "The check couldn't be completed. Try again in a moment.";
const copy = () => structuredClone(sampleReport) as any;

async function message(send: () => Promise<Response>) {
  try {
    await requestReport(samplePlan, new AbortController().signal, send);
  } catch (e) {
    return failureText(e);
  }
  assert.fail("the check should have failed");
}
const reply = (body: string, status: number) => message(async () => new Response(body, { status }));

test("a good reply is returned as the report", async () => {
  const send = async () => Response.json(sampleReport);
  assert.deepEqual(await requestReport(samplePlan, new AbortController().signal, send), sampleReport);
});

test("a refusal shows the server's words", async () => {
  const words = "Too many check requests. Try again in 5 seconds";
  assert.equal(await reply(JSON.stringify({ error: words }), 429), words);
});

test("replies without usable text get the general message", async () => {
  for (const body of ["<html>Bad gateway</html>", "", "null", "[]", "{}", '{"error":""}', '{"error":5}'])
    assert.equal(await reply(body, 502), FAILED, body);
  for (const body of ["<html></html>", "{}", "null", '{"error":"x"}'])
    assert.equal(await reply(body, 200), FAILED, body);
});

test("timeouts, lost connections and unknown errors", async () => {
  const throwing = (error: Error) => message(async () => Promise.reject(error));
  assert.equal(
    await throwing(new DOMException("signal timed out", "TimeoutError")),
    "The check took too long. Try again.",
  );
  assert.equal(
    await throwing(new TypeError("Failed to fetch")),
    "Couldn't reach FactLock. Check your connection and try again.",
  );
  assert.equal(await throwing(new Error("ECONNRESET at 10.0.0.1")), FAILED);
});

test("broken report shapes are refused", () => {
  assert.equal(isReport(copy()), true);
  const breaks: Record<string, (r: any) => void> = {
    "no plan": (r) => delete r.plan,
    "invalid plan": (r) => (r.plan.name = ""),
    "results not a list": (r) => (r.results = {}),
    "a result missing": (r) => r.results.pop(),
    "an extra result": (r) => r.results.push(r.results[0]),
    "results out of order": (r) => r.results.reverse(),
    "null result": (r) => (r.results[0] = null),
    "unknown status": (r) => (r.results[0].status = "verified"),
    "no trace": (r) => delete r.results[0].trace,
    "null step": (r) => (r.results[0].trace = [null]),
    "result without a time": (r) => delete r.results[0].checkedAt,
    "object as reason": (r) => (r.results[0].reason = {}),
    "object as reading": (r) => (r.results[0].actual = {}),
    "no affected list": (r) => delete r.affected,
    "affected without partId": (r) => (r.affected = [{ because: [] }]),
    "because not strings": (r) => (r.affected = [{ partId: "budget", because: [1] }]),
    "no time": (r) => delete r.checkedAt,
    "bad time": (r) => (r.checkedAt = "yesterday"),
  };
  for (const [name, damage] of Object.entries(breaks)) {
    const report = copy();
    damage(report);
    assert.equal(isReport(report), false, name);
  }
});

test("a stored report is reused only for the same plan and while recent", () => {
  const at = Date.parse(sampleReport.checkedAt);
  const text = storedReport(samplePlan, sampleReport);
  const minutes = (n: number) => at + n * 60_000;
  assert.deepEqual(reusableReport(text, samplePlan, minutes(0)), sampleReport);
  assert.ok(reusableReport(text, samplePlan, minutes(10) - 1));
  assert.equal(reusableReport(text, samplePlan, minutes(10)), undefined);
  assert.ok(reusableReport(text, samplePlan, minutes(-5)));
  assert.equal(reusableReport(text, samplePlan, minutes(-5) - 1), undefined);
  assert.equal(reusableReport(text, { ...samplePlan, name: "Other" }, at), undefined);
  for (const bad of [null, "", "{", "null", "{}", JSON.stringify({ plan: writePlanFile(samplePlan) })])
    assert.equal(reusableReport(bad, samplePlan, at), undefined, String(bad));
});

test("a draft differs only when the validated plan does", () => {
  const differs = (draft: string | null) => draftDiffers(draft, samplePlan);
  assert.equal(differs(null), false);
  assert.equal(differs(writePlanFile(samplePlan)), false);
  assert.equal(differs(JSON.stringify({ ...samplePlan, name: `  ${samplePlan.name}  ` })), false);
  assert.equal(differs(writePlanFile({ ...samplePlan, name: "Changed" })), true);
  assert.equal(differs(writePlanFile({ ...samplePlan, parts: [] })), true);
  assert.equal(differs(writePlanFile({ ...samplePlan, assumptions: [] })), true);
  assert.equal(differs("not json"), true);
  assert.equal(differs(""), true);
});
