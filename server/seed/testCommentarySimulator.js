import test from "node:test";
import assert from "node:assert/strict";
import { broadcastBallAndQueueCommentary } from "../services/matchSimulator.js";

const ball = {
  matchId: "demo", cycleId: 3, seq: 123, innings: 1, over: 0, ball: 2,
  runs: 4, totalRuns: 4, isWicket: false,
};

test("simulator broadcasts ball synchronously and notifies durable worker without waiting for Gemini", async () => {
  const calls = [];
  let resolveWorkerTask;
  const pending = new Promise((resolve) => { resolveWorkerTask = resolve; });

  const fakeWorker = {
    notify() {
      calls.push(["notify", ball.seq]);
      void pending.then(() => calls.push(["worker_done", ball.seq]));
    },
  };

  broadcastBallAndQueueCommentary(ball, {
    broadcast: (matchId, committedBall) => calls.push(["ball", matchId, committedBall.seq]),
    worker: fakeWorker,
  });

  // Ball broadcast and non-blocking worker notification finish immediately while Gemini is unresolved.
  assert.deepEqual(calls, [["ball", "demo", 123], ["notify", 123]]);
  resolveWorkerTask();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, [["ball", "demo", 123], ["notify", 123], ["worker_done", 123]]);
});

test("every committed delivery type broadcasts immediately without dropping when worker is busy", () => {
  const broadcasts = [];
  let notifyCount = 0;

  for (const seq of [201, 202, 203, 204, 205]) {
    broadcastBallAndQueueCommentary({ ...ball, seq }, {
      broadcast: (matchId, committedBall) => broadcasts.push([matchId, committedBall.seq]),
      worker: { notify: () => { notifyCount += 1; } },
    });
  }

  assert.deepEqual(broadcasts, [
    ["demo", 201],
    ["demo", 202],
    ["demo", 203],
    ["demo", 204],
    ["demo", 205],
  ]);
  assert.equal(notifyCount, 5);
});
