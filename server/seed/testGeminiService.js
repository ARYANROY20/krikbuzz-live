import test from "node:test";
import assert from "node:assert/strict";
import { createGeminiService, GeminiServiceError } from "../services/geminiService.js";

const response = (text) => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }],
});

test("shared client uses the configured Gemini Developer API key and model", async () => {
  const calls = [];
  const service = createGeminiService({
    env: { GEMINI_API_KEY: "test-secret-key", GEMINI_MODEL: "gemini-test-model" },
    logger: { error: () => assert.fail("unexpected failure log") },
    clientFactory: (apiKey) => {
      assert.equal(apiKey, "test-secret-key");
      return { models: { generateContent: async (request) => { calls.push(request); return response("grounded answer"); } } };
    },
  });

  const text = await service.generateText({ systemInstruction: "system-only", contents: "test-prompt" });
  assert.equal(text, "grounded answer");
  assert.equal(calls[0].model, "gemini-test-model");
  assert.equal(calls[0].contents, "test-prompt");
  assert.equal(calls[0].config.systemInstruction, "system-only");
  assert.ok(calls[0].config.abortSignal instanceof AbortSignal);
});

test("missing configuration returns a generic error and logs no secret or prompt", async () => {
  const logs = [];
  const service = createGeminiService({ env: {}, logger: { error: (...values) => logs.push(values) } });
  await assert.rejects(
    () => service.generateText({ systemInstruction: "private prompt", contents: "private user data" }),
    (error) => error instanceof GeminiServiceError
      && error.category === "missing_configuration"
      && error.message === "Gemini service is temporarily unavailable",
  );
  assert.deepEqual(logs, [["Gemini request failed:", { category: "missing_configuration" }]]);
});

test("provider failures normalize status and never log provider details", async () => {
  const logs = [];
  const service = createGeminiService({
    env: { GEMINI_API_KEY: "private-api-key" },
    logger: { error: (...values) => logs.push(values) },
    clientFactory: () => ({ models: { generateContent: async () => {
      const error = new Error("private-api-key provider body with private prompt");
      error.status = 429;
      throw error;
    } } }),
  });
  await assert.rejects(
    () => service.generateText({ systemInstruction: "private prompt", contents: "private user message" }),
    (error) => error instanceof GeminiServiceError
      && error.category === "provider_http_failure"
      && error.status === 429
      && !/private/.test(error.message),
  );
  assert.deepEqual(logs, [["Gemini request failed:", { category: "provider_http_failure", status: 429 }]]);
  assert.doesNotMatch(JSON.stringify(logs), /private-api-key|provider body|private prompt|private user message/);
});

test("timeout aborts the SDK request and is normalized safely", async () => {
  const logs = [];
  const service = createGeminiService({
    env: { GEMINI_API_KEY: "test-only-key" },
    logger: { error: (...values) => logs.push(values) },
    clientFactory: () => ({ models: { generateContent: ({ config }) => new Promise((_resolve, reject) => {
      config.abortSignal.addEventListener("abort", () => reject(new DOMException("private detail", "AbortError")), { once: true });
    }) } }),
  });
  await assert.rejects(
    () => service.generateText({ systemInstruction: "private prompt", contents: "private user data", timeoutMs: 5 }),
    (error) => error instanceof GeminiServiceError && error.category === "timeout_or_abort",
  );
  assert.deepEqual(logs, [["Gemini request failed:", { category: "timeout_or_abort" }]]);
});

test("empty or blocked model output is normalized", async () => {
  for (const modelResponse of [
    { candidates: [{ content: { parts: [] }, finishReason: "STOP" }] },
    { candidates: [{ content: { parts: [] }, finishReason: "SAFETY" }] },
  ]) {
    const service = createGeminiService({
      env: { GEMINI_API_KEY: "test-only-key" },
      logger: { error: () => {} },
      clientFactory: () => ({ models: { generateContent: async () => modelResponse } }),
    });
    await assert.rejects(
      () => service.generateText({ systemInstruction: "system", contents: "prompt" }),
      (error) => error instanceof GeminiServiceError
        && ["empty_output", "blocked_output"].includes(error.category),
    );
  }
});
