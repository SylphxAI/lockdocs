import assert from "node:assert/strict";
import { test } from "node:test";
import type { APIEvent } from "@solidjs/start/server";
import { BODY_TOO_LARGE, boundedJson, readBoundedText } from "../src/lib/bounded-json";
import { POST as liveOpsOfferPost } from "../src/routes/api/billing/liveops-offer";
import { POST as consentPost } from "../src/routes/api/consent";

const ORIGIN = "https://lockdocs.sylphx.com";

function chunkedRequest(
  path: string,
  contentType: string,
  chunk: Uint8Array,
  chunkCount: number,
  extraHeaders: Record<string, string> = {},
) {
  let pulled = 0;
  let canceled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled >= chunkCount) {
        controller.close();
        return;
      }
      pulled += 1;
      controller.enqueue(chunk);
    },
    cancel() {
      canceled = true;
    },
  });
  const request = new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      origin: ORIGIN,
      "content-type": contentType,
      ...extraHeaders,
    },
    body,
    duplex: "half",
  } as RequestInit);
  return { request, stats: () => ({ pulled, canceled }) };
}

test("readBoundedText rejects chunked overflow and cancels stream early", async () => {
  const { request, stats } = chunkedRequest(
    "/api/billing/liveops-offer",
    "application/json",
    new Uint8Array(1024).fill(0x61),
    100,
  );
  const result = await readBoundedText(request, 8192);
  assert.equal(result, BODY_TOO_LARGE);
  assert.equal(stats().canceled, true);
  assert.ok(stats().pulled <= 10, `expected early cancel, pulled=${stats().pulled}`);
});

test("readBoundedText rejects declared Content-Length over limit without reading body", async () => {
  const { request, stats } = chunkedRequest(
    "/api/consent",
    "application/x-www-form-urlencoded",
    new Uint8Array(64).fill(0x61),
    10,
    { "content-length": "9000" },
  );
  const result = await readBoundedText(request, 8192);
  assert.equal(result, BODY_TOO_LARGE);
  assert.equal(stats().canceled, true);
  assert.equal(stats().pulled, 0);
});

test("boundedJson preserves null return on overflow and valid parsing under limit", async () => {
  const big = chunkedRequest("/api/billing/liveops-offer", "application/json", new Uint8Array(1024).fill(0x78), 20);
  assert.equal(await boundedJson(big.request, 4096), null);
  assert.equal(big.stats().canceled, true);

  const ok = new Request(`${ORIGIN}/api/billing/liveops-offer`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ currency: "USD" }),
  });
  assert.deepEqual(await boundedJson(ok, 4096), { currency: "USD" });
});

test("POST /api/billing/liveops-offer returns 413 on chunked overflow without Content-Length", async () => {
  const { request, stats } = chunkedRequest(
    "/api/billing/liveops-offer",
    "application/json",
    new Uint8Array(4096).fill(0x20),
    20,
  );
  const response = await liveOpsOfferPost({ request } as APIEvent);
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: "payload_too_large" });
  assert.equal(stats().canceled, true);
  assert.ok(stats().pulled <= 6, `expected early cancel, pulled=${stats().pulled}`);
});

test("POST /api/billing/liveops-offer keeps 400 on malformed JSON under limit", async () => {
  const request = new Request(`${ORIGIN}/api/billing/liveops-offer`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: "{not-json",
  });
  const response = await liveOpsOfferPost({ request } as APIEvent);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "invalid_request" });
});

test("POST /api/consent returns 413 on chunked overflow without Content-Length and redirects when valid", async () => {
  const overflow = chunkedRequest(
    "/api/consent",
    "application/x-www-form-urlencoded",
    new Uint8Array(2048).fill(0x61),
    20,
  );
  const tooLarge = await consentPost({ request: overflow.request } as APIEvent);
  assert.equal(tooLarge.status, 413);
  assert.deepEqual(await tooLarge.json(), { error: "payload_too_large" });
  assert.equal(overflow.stats().canceled, true);
  assert.ok(overflow.stats().pulled <= 6, `expected early cancel, pulled=${overflow.stats().pulled}`);

  const valid = new Request(`${ORIGIN}/api/consent`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" },
    body: "choice=denied&next=%2Fpricing",
  });
  const ok = await consentPost({ request: valid } as APIEvent);
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get("location"), `${ORIGIN}/pricing`);
});
