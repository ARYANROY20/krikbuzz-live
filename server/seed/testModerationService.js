import test from "node:test";
import assert from "node:assert/strict";
import { createGeminiService, GeminiServiceError } from "../services/geminiService.js";
import {
  moderateChatMessage,
  ModerationUnavailableError,
} from "../services/moderationService.js";

test("moderation asks Gemini for strict structured decisions and maps allow", async () => {
  let request;
  const result = await moderateChatMessage("Great shot!", {
    generateText: async (value) => { request = value; return '{"decision":"allow"}'; },
  });
  assert.deepEqual(result, { flagged: false });
  assert.equal(request.responseMimeType, "application/json");
  assert.equal(Object.hasOwn(request, "responseJsonSchema"), false);
  assert.match(request.systemInstruction, /harassment, hate, threats, sexual content, spam, abusive language, dangerous content/);
  assert.match(request.contents, /Great shot!/);
});

test("structured reject maps to the existing flagged contract", async () => {
  const result = await moderateChatMessage("I will hurt you", {
    generateText: async () => '{"decision":"reject"}',
  });
  assert.deepEqual(result, { flagged: true });
});

test("moderation sends JSON MIME configuration through the SDK without a response schema", async () => {
  let sdkRequest;
  const gemini = createGeminiService({
    env: { GEMINI_API_KEY: "test-only-key", GEMINI_MODEL: "configured-test-model" },
    logger: { error: () => assert.fail("unexpected provider error") },
    clientFactory: () => ({ models: { generateContent: async (request) => {
      sdkRequest = request;
      return { candidates: [{ content: { parts: [{ text: '{"decision":"allow"}' }] }, finishReason: "STOP" }] };
    } } }),
  });

  const result = await moderateChatMessage("safe cricket chat", { generateText: gemini.generateText });
  assert.deepEqual(result, { flagged: false });
  assert.equal(sdkRequest.model, "configured-test-model");
  assert.equal(sdkRequest.config.responseMimeType, "application/json");
  assert.equal(Object.hasOwn(sdkRequest.config, "responseJsonSchema"), false);
});

test("Gemini failures, timeout and safety blocks fail closed with a generic error", async () => {
  for (const category of ["provider_http_failure", "timeout_or_abort", "blocked_output"]) {
    await assert.rejects(
      () => moderateChatMessage("private user message", {
        generateText: async () => { throw new GeminiServiceError(category, 429); },
      }),
      (error) => error instanceof ModerationUnavailableError
        && error.message === "Message moderation is temporarily unavailable",
    );
  }
});

test("HTTP 400, 429, authentication and unexpected provider errors stay fail closed", async () => {
  const errors = [
    Object.assign(new Error("private provider details"), {
      status: 400,
      error: { code: 400, status: "INVALID_ARGUMENT", message: "private schema detail" },
    }),
    Object.assign(new Error("private provider details"), {
      status: 429,
      error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "private quota detail" },
    }),
    Object.assign(new Error("private provider details"), {
      status: 401,
      error: { code: 401, status: "UNAUTHENTICATED", message: "private auth detail" },
    }),
    { status: "400", message: "unexpected private SDK shape" },
  ];

  for (const providerError of errors) {
    await assert.rejects(
      () => moderateChatMessage("private user message", {
        generateText: async () => { throw providerError; },
      }),
      (error) => error instanceof ModerationUnavailableError
        && error.message === "Message moderation is temporarily unavailable",
    );
  }
});

test("empty, malformed and invalid structured decisions fail closed", async () => {
  for (const output of [
    "",
    "not json",
    "{}",
    '{"decision":"maybe"}',
    '{"decision":"allow","extra":true}',
    "null",
  ]) {
    await assert.rejects(
      () => moderateChatMessage("private user message", { generateText: async () => output }),
      ModerationUnavailableError,
    );
  }
});

test("missing shared service and invalid message input fail closed", async () => {
  await assert.rejects(() => moderateChatMessage("hello", { generateText: null }), ModerationUnavailableError);
  await assert.rejects(() => moderateChatMessage(42), ModerationUnavailableError);
});
