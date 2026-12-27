import test from "node:test";
import assert from "node:assert/strict";
import Commentary from "../models/Commentary.js";
import {
  CommentaryUnavailableError,
  getCommentaryFailureDiagnostic,
  generateAndPersistCommentary,
  generateBallCommentary,
  shouldGenerateCommentary,
} from "../services/commentaryService.js";
import { GeminiServiceError } from "../services/geminiService.js";

const ball = {
  matchId: "demo", cycleId: 2, seq: 123, innings: 1, over: 4, ball: 2,
  batter: "Batter", bowler: "Bowler", runs: 4, extras: 0,
  extraType: null, totalRuns: 4, isWicket: false, wicketType: null,
};
test("commentary uses the shared Gemini service and sends only committed delivery context", async () => {
  let request;
  const text = await generateBallCommentary(ball, {
    scoreboard: { innings: 1, battingTeam: "Alpha", runs: 4, wickets: 0, legalBalls: 2 },
    generateText: async (value) => {
      request = value;
      return "Four runs from the committed delivery.";
    },
  });
  assert.equal(text, "Four runs from the committed delivery.");
  assert.match(request.systemInstruction, /Do not invent players, scores, statistics, wickets, events/);
  assert.match(request.contents, /\"totalRuns\":4/);
  assert.match(request.contents, /\"battingTeam\":\"Alpha\"/);
});

test("Gemini provider errors stay generic and preserve safe diagnostic categories", async () => {
  const providerFailure = await generateBallCommentary(ball, {
    generateText: async () => { throw new GeminiServiceError("provider_http_failure", 429); },
  }).catch((error) => error);
  assert.ok(providerFailure instanceof CommentaryUnavailableError);
  assert.equal(providerFailure.message, "Commentary generation is temporarily unavailable");
  assert.deepEqual(getCommentaryFailureDiagnostic(providerFailure), { category: "provider_http_failure", status: 429 });
  await assert.rejects(
    () => generateBallCommentary(ball, {
      generateText: async () => { throw new GeminiServiceError("timeout_or_abort"); },
    }),
    (error) => error instanceof CommentaryUnavailableError && error.category === "timeout_or_abort",
  );
});

test("empty, multiline, and overlong Gemini output is rejected", async () => {
  for (const text of ["", "   ", "line one\nline two", "word ".repeat(41)]) {
    await assert.rejects(
      () => generateBallCommentary(ball, { generateText: async () => text }),
      CommentaryUnavailableError,
    );
  }
});

test("diagnostic metadata is allowlisted", () => {
  assert.deepEqual(getCommentaryFailureDiagnostic({
    category: "provider_http_failure",
    status: 600,
    requestId: "req_test-123\nprovider secret",
    message: "private token=secret",
  }), { category: "provider_http_failure" });
  assert.deepEqual(getCommentaryFailureDiagnostic({
    category: "timeout_or_abort",
    status: 504,
    requestId: "req_valid_123",
    message: "private prompt and secret",
  }), { category: "timeout_or_abort", status: 504, requestId: "req_valid_123" });
});

test("selective commentary triggers wickets, boundaries, milestone crossings and completed overs", () => {
  assert.equal(shouldGenerateCommentary({ ...ball, runs: 0, isWicket: true, ball: 1 }), true);
  assert.equal(shouldGenerateCommentary({ ...ball, runs: 4, isWicket: false, ball: 1 }), true);
  assert.equal(shouldGenerateCommentary({ ...ball, runs: 1, totalRuns: 1, isWicket: false, ball: 6 }), true);
  assert.equal(shouldGenerateCommentary({ ...ball, runs: 0, totalRuns: 1, isWicket: false, extraType: "wide", ball: 6 }), false);
  assert.equal(shouldGenerateCommentary(
    { ...ball, runs: 1, totalRuns: 1, isWicket: false, ball: 2 },
    { runs: 50 },
  ), true);
  assert.equal(shouldGenerateCommentary(
    { ...ball, runs: 1, totalRuns: 1, isWicket: false, ball: 2 },
    { runs: 51 },
  ), false);
  assert.equal(shouldGenerateCommentary({ ...ball, runs: 1, totalRuns: 1, isWicket: false, ball: 2 }), false);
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
