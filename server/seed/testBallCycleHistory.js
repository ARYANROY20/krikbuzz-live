import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import WebSocket from "ws";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import { getBalls } from "../controllers/ballController.js";
import { initializeWebSocket } from "../services/websocket.js";

const matchId = "cycle-history-test";
const storedBalls = Array.from({ length: 15 }, (_, index) => ({
  matchId, cycleId: Math.floor(index / 5) + 1, seq: index + 1, innings: 1,
  over: 0, ball: (index % 5) + 1,
}));
const waitFor = async (predicate) => {
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail("WebSocket did not finish replay");
};

test("after three cycles, default endpoints retain 15-ball replay while web subscriptions need only current-cycle data", async () => {
  const originalMatchFindOne = Match.findOne;
  const originalBallFind = Ball.find;
  const match = { matchId, cycleId: 3, lastSeq: 15, status: "live", currentInnings: 1 };
  const queryFor = (filter) => {
    let selected = storedBalls.filter((ball) => ball.matchId === filter.matchId && ball.seq > (filter.seq?.$gt ?? -1));
    if (filter.cycleId !== undefined) selected = selected.filter((ball) => ball.cycleId === filter.cycleId);
    if (filter.$or) selected = selected.filter((ball) => filter.$or.some((condition) =>
      condition.cycleId === ball.cycleId || (condition.cycleId?.$exists === false && ball.cycleId === 1)));
    return {
      sort() { return this; },
      lean: async () => selected,
    };
  };
  Match.findOne = () => ({ lean: async () => match, then: (resolve) => resolve(match) });
  Ball.find = (filter) => queryFor(filter);
  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let server;
  let wss;
  const sockets = [];
  try {
    await getBalls({ params: { id: matchId }, query: {} }, response);
    assert.equal(response.body.balls.length, 15, "GET /balls default still returns all three cycles");
    const currentCycleResponse = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await getBalls({ params: { id: matchId }, query: { since: "0", cycleId: "3" } }, currentCycleResponse);
    assert.equal(currentCycleResponse.body.balls.length, 5, "cycle-scoped initial REST load returns only cycle 3");

    server = createServer();
    wss = initializeWebSocket(server, { heartbeatIntervalMs: 60_000 });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `ws://127.0.0.1:${server.address().port}/ws?matchId=${matchId}`;
    const connect = (suffix) => new Promise((resolve) => {
      const counts = { balls: 0 };
      const socket = new WebSocket(`${base}${suffix}`);
      sockets.push(socket);
      socket.on("message", (raw) => {
        const message = JSON.parse(raw.toString());
        if (message.type === "ball") counts.balls += 1;
        if (message.type === "connected") resolve(counts);
      });
    });
    const [defaultReplay, chatSinceCurrent, commentarySinceCurrent, mainFeedSinceCurrent] = await Promise.all([
      connect(""),
      connect("&cycleId=3&since=15"),
      connect("&since=15"),
      connect("&since=15"),
    ]);
    assert.deepEqual([defaultReplay.balls, chatSinceCurrent.balls, commentarySinceCurrent.balls, mainFeedSinceCurrent.balls], [15, 0, 0, 0]);
    console.log("Ball replay counts across 3 cycles: default /ws=15; chat WS since=15=0; commentary WS since=15=0; main WS since=15=0; active-cycle REST=5.");
  } finally {
    for (const socket of sockets) socket.close();
    if (wss) await new Promise((resolve) => wss.close(resolve));
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    Match.findOne = originalMatchFindOne;
    Ball.find = originalBallFind;
  }
});
