import test from "node:test";
import assert from "node:assert/strict";
import Commentary from "../models/Commentary.js";
import {
  CommentaryUnavailableError,
  generateAndPersistCommentary,
  generateBallCommentary,
} from "../services/commentaryService.js";

const ball = {
  matchId: "demo", cycleId: 2, seq: 123, innings: 1, over: 4, ball: 2,
  batter: "Batter", bowler: "Bowler", runs: 4, extras: 0,
  extraType: null, totalRuns: 4, isWicket: false, wicketType: null,
};
const response = (payload, ok = true) => ({ ok, json: async () => payload });
const output = (text) => ({ output: [{ content: [{ type: "output_text", text }] }] });

test("generation uses the Responses API and validates concise grounded text", async () => {
  let request;
  const text = await generateBallCommentary(ball, {
    apiKey: "test-only-key",
    model: "test-model",
    fetchImpl: async (...args) => { request = args; return response(output("Four runs from the committed delivery.")); },
  });
  assert.equal(text, "Four runs from the committed delivery.");
  assert.equal(request[0], "https://api.openai.com/v1/responses");
  const body = JSON.parse(request[1].body);
  assert.equal(body.model, "test-model");
  assert.match(body.input[1].content, /\"totalRuns\":4/);
  assert.equal(request[1].headers.Authorization, "Bearer test-only-key");
});

test("missing key and provider failures reject safely", async () => {
  await assert.rejects(
    () => generateBallCommentary(ball, { apiKey: "", fetchImpl: async () => assert.fail("fetch called") }),
    CommentaryUnavailableError,
  );
  await assert.rejects(
    () => generateBallCommentary(ball, { apiKey: "test-only-key", fetchImpl: async () => response({}, false) }),
    CommentaryUnavailableError,
  );
});

test("request timeout aborts and rejects safely", async () => {
  const fetchImpl = (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () => reject(new Error("private provider detail")), { once: true });
  });
  await assert.rejects(
    () => generateBallCommentary(ball, { apiKey: "test-only-key", fetchImpl, timeoutMs: 5 }),
    CommentaryUnavailableError,
  );
});

test("malformed, empty, multiline, and overlong responses are rejected", async () => {
  for (const payload of [{}, output("   "), output("line one\nline two"), output("word ".repeat(41))]) {
    await assert.rejects(
      () => generateBallCommentary(ball, { apiKey: "test-only-key", fetchImpl: async () => response(payload) }),
      CommentaryUnavailableError,
    );
  }
});

test("commentary persistence is unique and skips existing and raced duplicate records", async () => {
  const originalExists = Commentary.exists;
  const originalCreate = Commentary.create;
  let exists = false;
  let generated = 0;
  let creates = 0;
  Commentary.exists = async (filter) => {
    assert.deepEqual(filter, { matchId: "demo", cycleId: 2, seq: 123 });
    return exists ? { _id: "existing" } : null;
  };
  Commentary.create = async () => {
    creates += 1;
    const error = new Error("not exposed");
    error.code = 11000;
    throw error;
  };
  try {
    exists = true;
    assert.equal(await generateAndPersistCommentary(ball, { generate: async () => { generated += 1; return "line"; } }), null);
    assert.equal(generated, 0);

    exists = false;
    assert.equal(await generateAndPersistCommentary(ball, { generate: async () => { generated += 1; return "line"; } }), null);
    assert.equal(generated, 1);
    assert.equal(creates, 1);
  } finally {
    Commentary.exists = originalExists;
    Commentary.create = originalCreate;
  }

  const uniqueIndex = Commentary.schema.indexes().find(([fields, options]) =>
    fields.matchId === 1 && fields.cycleId === 1 && fields.seq === 1 && options.unique === true,
  );
  assert.ok(uniqueIndex);
});

test("concurrent requests for the same ball make only one generation call", async () => {
  const originalExists = Commentary.exists;
  const originalCreate = Commentary.create;
  Commentary.exists = async () => null;
  Commentary.create = async (record) => ({ ...record, createdAt: new Date("2026-01-01T00:00:00.000Z") });
  let generationCalls = 0;
  let startGeneration;
  let finishGeneration;
  const started = new Promise((resolve) => { startGeneration = resolve; });
  const generation = new Promise((resolve) => { finishGeneration = resolve; });
  const generate = () => {
    generationCalls += 1;
    startGeneration();
    return generation;
  };
  try {
    const first = generateAndPersistCommentary(ball, { generate });
    await started;
    const duplicate = await generateAndPersistCommentary(ball, { generate });
    assert.equal(duplicate, null);
    assert.equal(generationCalls, 1);
    finishGeneration("One boundary from the committed delivery.");
    assert.equal((await first).text, "One boundary from the committed delivery.");
  } finally {
    Commentary.exists = originalExists;
    Commentary.create = originalCreate;
  }
});

test("in-flight key is released after a generation failure", async () => {
  const originalExists = Commentary.exists;
  const originalCreate = Commentary.create;
  Commentary.exists = async () => null;
  Commentary.create = async (record) => ({ ...record, createdAt: new Date("2026-01-01T00:00:00.000Z") });
  let generationCalls = 0;
  try {
    await assert.rejects(
      () => generateAndPersistCommentary(ball, {
        generate: async () => { generationCalls += 1; throw new Error("provider unavailable"); },
      }),
      /provider unavailable/,
    );
    const saved = await generateAndPersistCommentary(ball, {
      generate: async () => { generationCalls += 1; return "One boundary from the committed delivery."; },
    });
    assert.equal(generationCalls, 2);
    assert.equal(saved.text, "One boundary from the committed delivery.");
  } finally {
    Commentary.exists = originalExists;
    Commentary.create = originalCreate;
  }
});
