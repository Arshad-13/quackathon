import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import tls from "node:tls";
import { trustWindowsCertificates } from "../src/certificates.ts";

/** Pretends to run on another system, and puts the real one back after the test. */
function onPlatform(t: TestContext, platform: NodeJS.Platform) {
  const real = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { ...real, value: platform });
  t.after(() => Object.defineProperty(process, "platform", real));
}

/** Replaces both functions, so that no test changes the certificates of this process. */
function fakeTls(t: TestContext) {
  return {
    get: t.mock.method(tls, "getCACertificates", (type?: string) => [`${type} certificate`]),
    set: t.mock.method(tls, "setDefaultCACertificates", () => {}),
  };
}

test("on Windows, Node trusts its own certificates and the system's", (t) => {
  onPlatform(t, "win32");
  const { set } = fakeTls(t);
  trustWindowsCertificates();
  assert.equal(set.mock.callCount(), 1);
  assert.deepEqual(set.mock.calls[0].arguments, [["default certificate", "system certificate"]]);
});

test("does nothing on other systems", (t) => {
  onPlatform(t, "linux");
  const { get, set } = fakeTls(t);
  trustWindowsCertificates();
  assert.deepEqual([get.mock.callCount(), set.mock.callCount()], [0, 0]);
});

test("never throws", (t) => {
  onPlatform(t, "win32");
  const { set } = fakeTls(t);
  set.mock.mockImplementation(() => {
    throw new Error("no");
  });
  assert.doesNotThrow(trustWindowsCertificates);
  assert.equal(set.mock.callCount(), 1);
});
