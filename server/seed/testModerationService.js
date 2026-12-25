import test from "node:test";
import assert from "node:assert/strict";
import {
  moderateChatMessage,
  ModerationUnavailableError,
} from "../services/moderationService.js";

const response = (payload, ok = true) => ({ ok, json: async () => payload });

test("safe message calls the OpenAI moderation endpoint and accepts an unflagged result", async () => {
  let call;
  const result = await moderateChatMessage("hello", {
    apiKey: "test-only-key",
    fetchImpl: async (...args) => { call = args; return response({ results: [{ flagged: false }] }); },
  });
  assert.equal(result.flagged, false);
  assert.equal(call[0], "https://api.openai.com/v1/moderations");
  assert.equal(call[1].headers.Authorization, "Bearer test-only-key");
  assert.deepEqual(JSON.parse(call[1].body), { model: "omni-moderation-latest", input: "hello" });
});

test("flagged result is returned to the caller for HTTP 422 handling", async () => {
  const result = await moderateChatMessage("flagged", {
    apiKey: "test-only-key",
    fetchImpl: async () => response({ results: [{ flagged: true }] }),
  });
  assert.equal(result.flagged, true);
});

test("missing configuration, invalid response, provider failure, and timeout fail safely", async () => {
  await assert.rejects(
    () => moderateChatMessage("hello", { apiKey: "", fetchImpl: async () => response({}) }),
    ModerationUnavailableError,
  );
  await assert.rejects(
    () => moderateChatMessage("hello", { apiKey: "test-only-key", fetchImpl: async () => response({ results: [] }) }),
    ModerationUnavailableError,
  );
  await assert.rejects(
    () => moderateChatMessage("hello", { apiKey: "test-only-key", fetchImpl: async () => response({}, false) }),
    ModerationUnavailableError,
  );
  await assert.rejects(
    () => moderateChatMessage("hello", { apiKey: "test-only-key", fetchImpl: async () => { throw new Error("secret response detail"); } }),
    ModerationUnavailableError,
  );

  const timeoutFetch = (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });
  await assert.rejects(
    () => moderateChatMessage("hello", { apiKey: "test-only-key", fetchImpl: timeoutFetch, timeoutMs: 5 }),
    ModerationUnavailableError,
  );
});
