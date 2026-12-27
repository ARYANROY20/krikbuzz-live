import test from "node:test";
import assert from "node:assert/strict";
import { broadcastBallAndQueueCommentary } from "../services/matchSimulator.js";
import { CommentaryUnavailableError } from "../services/commentaryService.js";

const ball = { matchId: "demo", cycleId: 3, seq: 123, totalRuns: 4 };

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
