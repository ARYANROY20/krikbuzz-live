import test from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "@google/genai";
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
  assert.deepEqual(logs, [["Gemini request failed:", { category: "quota_or_rate_limit", status: 429 }]]);
  assert.doesNotMatch(JSON.stringify(logs), /private-api-key|provider body|private prompt|private user message/);
});

test("provider errors log only allowlisted codes and coarse categories", async () => {
  const cases = [
    {
      status: 400,
      error: { code: 400, status: "INVALID_ARGUMENT", message: "responseJsonSchema invalid PRIVATE PROVIDER DETAIL" },
      category: "schema_validation",
      providerCode: "INVALID_ARGUMENT",
    },
    {
      status: 400,
      error: { status: "INVALID_ARGUMENT", message: "private argument details" },
      category: "invalid_argument",
      providerCode: "INVALID_ARGUMENT",
    },
    {
      status: 429,
      error: { status: "RESOURCE_EXHAUSTED", message: "private quota detail" },
      category: "quota_or_rate_limit",
      providerCode: "RESOURCE_EXHAUSTED",
    },
    {
      status: 401,
      error: { status: "UNAUTHENTICATED", message: "private auth detail" },
      category: "authentication",
      providerCode: "UNAUTHENTICATED",
    },
    {
      status: 418,
      error: { status: "UNRECOGNIZED_PRIVATE_CODE", message: "private provider detail" },
      category: "unknown_provider_error",
    },
  ];

  for (const providerError of cases) {
    const logs = [];
    const service = createGeminiService({
      env: { GEMINI_API_KEY: "private-api-key" },
      logger: { error: (...values) => logs.push(values) },
      clientFactory: () => ({ models: { generateContent: async () => { throw providerError; } } }),
    });
    await assert.rejects(
      () => service.generateText({ systemInstruction: "private prompt", contents: "private user message" }),
      GeminiServiceError,
    );
    assert.deepEqual(logs[0], ["Gemini request failed:", {
      category: providerError.category,
      ...(Number.isInteger(providerError.status) ? { status: providerError.status } : {}),
      ...(providerError.providerCode ? { providerCode: providerError.providerCode } : {}),
    }]);
    assert.doesNotMatch(JSON.stringify(logs), /private|UNRECOGNIZED/);
  }
});

test("SDK serialized error bodies yield only safe provider reason and field identifiers", async () => {
  const logs = [];
  const providerError = new ApiError({ message: JSON.stringify({
    error: {
      code: 400,
      status: "INVALID_ARGUMENT",
      message: "PRIVATE PROVIDER BODY WITH USER CONTENT",
      details: [
        {
          "@type": "type.googleapis.com/google.rpc.BadRequest",
          fieldViolations: [{
            field: "generationConfig.responseJsonSchema",
            description: "PRIVATE DESCRIPTION THAT MUST NOT BE LOGGED",
          }],
        },
        {
          "@type": "type.googleapis.com/google.rpc.ErrorInfo",
          reason: "FIELD_VIOLATION",
          domain: "private-domain.example",
          metadata: { private: "DO NOT LOG" },
        },
      ],
    },
  }), status: 400 });
  const service = createGeminiService({
    env: { GEMINI_API_KEY: "private-api-key" },
    logger: { error: (...values) => logs.push(values) },
    clientFactory: () => ({ models: { generateContent: async () => { throw providerError; } } }),
  });

  await assert.rejects(
    () => service.generateText({ systemInstruction: "private prompt", contents: "private user message" }),
    GeminiServiceError,
  );
  assert.deepEqual(logs, [["Gemini request failed:", {
    category: "schema_validation",
    status: 400,
    providerCode: "INVALID_ARGUMENT",
    providerReason: "FIELD_VIOLATION",
    providerField: "generationConfig.responseJsonSchema",
  }]]);
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE|private|DO NOT LOG|description/);
});

test("unexpected SDK error structures are classified without exposing their values", async () => {
  const logs = [];
  const unusualError = { status: "400", message: "PRIVATE DETAILS", error: null };
  const service = createGeminiService({
    env: { GEMINI_API_KEY: "private-api-key" },
    logger: { error: (...values) => logs.push(values) },
    clientFactory: () => ({ models: { generateContent: async () => { throw unusualError; } } }),
  });
  await assert.rejects(
    () => service.generateText({ systemInstruction: "private prompt", contents: "private user message" }),
    (error) => error instanceof GeminiServiceError && error.category === "provider_failure",
  );
  assert.deepEqual(logs, [["Gemini request failed:", { category: "unknown_provider_error" }]]);
  assert.doesNotMatch(JSON.stringify(logs), /private/i);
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
  assert.deepEqual(logs, [["Gemini request failed:", { category: "timeout" }]]);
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
