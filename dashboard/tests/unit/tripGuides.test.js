import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { createGuideAttempt, deleteTripGuide, uploadTripGuide } from "../../src/services/tripGuides.js";

const originalFetch = globalThis.fetch;
const originalStorage = globalThis.localStorage;
globalThis.localStorage = { getItem: () => JSON.stringify({ token: "backend-jwt" }) };
after(() => { globalThis.fetch = originalFetch; globalThis.localStorage = originalStorage; });
const file = () => new File(["%PDF-1.4\n%%EOF"], "Guía.pdf", { type: "application/pdf" });
const attachment = { id: "attachment-one", uploadStatus: "pending" };
const prepared = (created = true) => ({ created, attachment, upload: { signedUrl: "https://storage.invalid/upload?token=temporary-token", maxBytes: 10485760 } });
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let calls;
beforeEach(() => { calls = []; });

test("deletes through the authenticated API with encoded identifiers and propagates Storage errors", async () => {
  globalThis.fetch = async (url, options) => {
    calls.push([url, options]);
    return reply({ attachmentId: "guide-one", deleted: true });
  };
  assert.equal((await deleteTripGuide("trip/one", "guide/one")).deleted, true);
  assert.equal(calls[0][0], "/api/viajes/trip%2Fone/adjuntos/guide%2Fone");
  assert.equal(calls[0][1].method, "DELETE");
  assert.equal(calls[0][1].headers.Authorization, "Bearer backend-jwt");
  globalThis.fetch = async () => reply({ error: "Storage no disponible" }, 503);
  await assert.rejects(deleteTripGuide("trip-one", "guide-one"), { status: 503, message: "Storage no disponible" });
});

test("validates files before generating an attempt and keeps different selections independent", () => {
  const a = createGuideAttempt(file());
  assert.notEqual(a.key, createGuideAttempt(file()).key);
  for (const bad of [new File(["svg"], "guide.svg", { type: "image/svg+xml" }), new File([], "empty.pdf", { type: "application/pdf" }), new File(["bad"], "guide.png", { type: "application/pdf" })]) assert.throws(() => createGuideAttempt(bad));
  const jpg = createGuideAttempt(new File(["jpg"], "photo.jpg", { type: "image/jpg" }));
  assert.equal(jpg.contentType, "image/jpeg");
});

test("uploads without JWT/cookies and confirms; an already confirmed attempt never uploads again", async () => {
  globalThis.fetch = async (url, options) => {
    calls.push([url, options]);
    if (url.includes("/iniciar")) return reply(prepared());
    if (url.startsWith("https://storage.invalid")) return new Response("", { status: 200 });
    return reply({ attachment: { ...attachment, uploadStatus: "ready" } });
  };
  const attempt = createGuideAttempt(file());
  await uploadTripGuide("trip-one", attempt);
  const [, upload] = calls.find(([url]) => url.startsWith("https://storage.invalid"));
  assert.deepEqual(upload.headers, { "Content-Type": "application/pdf" });
  assert.equal(upload.credentials, "omit");
  assert.equal(upload.referrerPolicy, "no-referrer");
  assert.equal(calls[0][1].headers.Authorization, "Bearer backend-jwt");
  const count = calls.length;
  await uploadTripGuide("trip-one", attempt);
  assert.equal(calls.length, count);
});

test("retries the same idempotency key after a failed signature", async () => {
  let failures = 1;
  globalThis.fetch = async (url, options) => {
    calls.push([url, options]);
    if (url.includes("/iniciar")) return failures-- > 0 ? reply({ error: "Storage no disponible" }, 503) : reply(prepared());
    if (url.startsWith("https://storage.invalid")) return new Response("");
    return reply({ attachment: { ...attachment, uploadStatus: "ready" } });
  };
  const attempt = createGuideAttempt(file());
  await assert.rejects(uploadTripGuide("trip-one", attempt));
  await uploadTripGuide("trip-one", attempt);
  const keys = calls.filter(([url]) => url.includes("/iniciar")).map(([, options]) => options.headers["Idempotency-Key"]);
  assert.deepEqual(keys, [attempt.key, attempt.key]);
});

test("recovers a lost upload response by confirming the existing file instead of PUT again", async () => {
  globalThis.fetch = async (url, options) => {
    calls.push([url, options]);
    if (url.includes("/iniciar")) return reply(prepared(false));
    if (url.includes("/confirmar")) return reply({ attachment: { ...attachment, uploadStatus: "ready" } });
    throw new Error("Must not upload");
  };
  await uploadTripGuide("trip-one", createGuideAttempt(file()));
  assert.equal(calls.length, 2);
});

test("a retried pending file not found in Storage gets uploaded then confirmed", async () => {
  let confirms = 0;
  globalThis.fetch = async (url) => {
    calls.push([url]);
    if (url.includes("/iniciar")) return reply(prepared(false));
    if (url.startsWith("https://storage.invalid")) return new Response("");
    return confirms++ === 0 ? reply({ error: "No subido", code: "UPLOAD_NOT_FOUND" }, 409) : reply({ attachment: { ...attachment, uploadStatus: "ready" } });
  };
  await uploadTripGuide("trip-one", createGuideAttempt(file()));
  assert.equal(calls.length, 4);
});

test("a failed PUT can still succeed when the backend verifies the completed upload", async () => {
  globalThis.fetch = async (url) => {
    if (url.includes("/iniciar")) return reply(prepared());
    if (url.startsWith("https://storage.invalid")) throw new Error("Network response lost");
    return reply({ attachment: { ...attachment, uploadStatus: "ready" } });
  };
  assert.equal((await uploadTripGuide("trip-one", createGuideAttempt(file()))).uploadStatus, "ready");
});

test("validation failures and expired attempts never silently create another attachment", async () => {
  globalThis.fetch = async (url) => {
    calls.push([url]);
    return url.includes("/iniciar") ? reply(prepared(false)) : reply({ error: "Contenido inválido", code: "FILE_CONTENT_MISMATCH" }, 422);
  };
  await assert.rejects(uploadTripGuide("trip-one", createGuideAttempt(file())), (error) => error.status === 422);
  assert.equal(calls.length, 2);
  globalThis.fetch = async () => reply({ error: "Carga vencida", code: "UPLOAD_EXPIRED" }, 410);
  await assert.rejects(uploadTripGuide("trip-one", createGuideAttempt(file())), (error) => error.status === 410);
});

test("a cancelled operation performs no requests", async () => {
  const controller = new AbortController(); controller.abort();
  globalThis.fetch = async () => { throw new Error("No requests expected"); };
  await assert.rejects(uploadTripGuide("trip-one", createGuideAttempt(file()), { signal: controller.signal }), { name: "AbortError" });
});
