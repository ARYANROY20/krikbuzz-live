import test from "node:test";
import assert from "node:assert/strict";
import { broadcastBallAndQueueCommentary } from "../services/matchSimulator.js";
import { CommentaryUnavailableError } from "../services/commentaryService.js";

const ball = {
  matchId: "demo", cycleId: 3, seq: 123, innings: 1, over: 0, ball: 2,
  runs: 4, totalRuns: 4, isWicket: false,
};

test("simulator helper broadcasts before starting detached commentary work", async () => {
  const calls = [];
  let finishGeneration;
  const pending = new Promise((resolve) => { finishGeneration = resolve; });
  broadcastBallAndQueueCommentary(ball, {
    broadcast: (matchId, committedBall) => calls.push(["ball", matchId, committedBall.seq]),
    generate: (committedBall) => { calls.push(["generate", committedBall.seq]); return pending; },
    broadcastGenerated: (matchId, event) => calls.push(["commentary", matchId, event]),
    logger: { error: () => assert.fail("unexpected background error") },
  });
  assert.deepEqual(calls, [["ball", "demo", 123]]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, [["ball", "demo", 123], ["generate", 123]]);
  finishGeneration({ text: "Four runs from the delivery.", createdAt: "2026-01-01T00:00:00.000Z" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls[2][0], "commentary");
  assert.deepEqual(calls[2][2], {
    cycleId: 3,
    seq: 123,
    commentary: { text: "Four runs from the delivery.", createdAt: "2026-01-01T00:00:00.000Z" },
  });
});

test("commentary failure is logged with safe diagnostic fields and does not escape the simulator tick", async () => {
  const errors = [];
  assert.doesNotThrow(() => broadcastBallAndQueueCommentary(ball, {
    broadcast: () => {},
    generate: async () => {
      const error = new CommentaryUnavailableError("provider_http_failure", { status: 401, requestId: "req_test-123" });
      error.message = "private token=do-not-log";
      throw error;
    },
    broadcastGenerated: () => assert.fail("failed generation was broadcast"),
    logger: { error: (...args) => errors.push(args) },
  }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(errors, [["Commentary background job failed:", {
    category: "provider_http_failure", status: 401, requestId: "req_test-123",
  }]]);
  assert.doesNotMatch(JSON.stringify(errors), /do-not-log|private/);
});

test("every ball broadcasts when selective commentary is skipped", async () => {
  const broadcasts = [];
  let generationCalls = 0;
  broadcastBallAndQueueCommentary({ ...ball, seq: 124, runs: 1, totalRuns: 1, ball: 2 }, {
    broadcast: (matchId, committedBall) => broadcasts.push([matchId, committedBall.seq]),
    generate: async () => { generationCalls += 1; return null; },
    broadcastGenerated: () => assert.fail("skipped commentary must not be broadcast"),
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(broadcasts, [["demo", 124]]);
  assert.equal(generationCalls, 0);
});

test("completed overs and milestone deliveries queue commentary", async () => {
  const generated = [];
  const generate = async (committedBall) => { generated.push(committedBall.seq); return null; };
  for (const [seq, ballNumber, runs, totalRuns, scoreRuns] of [
    [125, 6, 1, 1, 20],
    [126, 2, 1, 1, 50],
  ]) {
    broadcastBallAndQueueCommentary({ ...ball, seq, ball: ballNumber, runs, totalRuns }, {
      broadcast: () => {}, generate, scoreboard: { runs: scoreRuns },
    });
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(generated, [125, 126]);
});
