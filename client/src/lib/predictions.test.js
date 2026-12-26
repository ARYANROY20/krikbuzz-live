import test from "node:test";
import assert from "node:assert/strict";
import { fetchLeaderboard, fetchMyPrediction, submitPrediction } from "./chatApi.js";
import { createPredictionSubmitter, getLeaderboardState, getPredictionAccess, getPredictionContext, readLeaderboard } from "./predictions.js";

const response = (payload, ok = true, status = 200) => ({ ok, status, json: async () => payload });
const match = (legalBalls = 0, overrides = {}) => ({
  matchId: "demo", cycleId: 3, status: "live", maxOvers: 20,
  currentInnings: { inningsNumber: 2, legalBalls, wickets: 1, status: "live" }, ...overrides,
});

test("prediction submission posts authenticated backend bucket and context", async () => {
  let call;
  const result = await submitPrediction("demo", { innings: 2, over: 1, bucket: "6-10" }, "session-token", {
    fetchImpl: async (...args) => { call = args; return response({ prediction: { bucket: "6-10" } }); },
  });
  assert.equal(call[0], "http://localhost:5000/api/matches/demo/predictions");
  assert.equal(call[1].method, "POST");
  assert.equal(call[1].headers.Authorization, "Bearer session-token");
  assert.deepEqual(JSON.parse(call[1].body), { innings: 2, over: 1, bucket: "6-10" });
  assert.equal(result.prediction.bucket, "6-10");
});

test("duplicate in-flight prediction calls submit only once", async () => {
  let resolve;
  let requests = 0;
  const submit = createPredictionSubmitter(() => { requests += 1; return new Promise((done) => { resolve = done; }); });
  const context = getPredictionContext(match(6));
  const first = submit(context, "0-5", "token");
  assert.deepEqual(await submit(context, "6-10", "token"), { duplicate: true });
  assert.equal(requests, 1);
  resolve({ prediction: { bucket: "0-5" } });
  await first;
});

test("saved prediction lookup is authenticated and restores the current bucket", async () => {
  let call;
  const result = await fetchMyPrediction("demo", { cycleId: 3, innings: 2, over: 1 }, "token", {
    fetchImpl: async (...args) => { call = args; return response({ prediction: { bucket: "11+" } }); },
  });
  assert.match(call[0], /predictions\/me\?cycleId=3&innings=2&over=1$/);
  assert.equal(call[1].headers.Authorization, "Bearer token");
  assert.equal(result.prediction.bucket, "11+");
});

test("locked backend rejection is preserved for presentation", async () => {
  await assert.rejects(() => submitPrediction("demo", { innings: 2, over: 1, bucket: "0-5" }, "token", {
    fetchImpl: async () => response({ message: "Predictions for this over are locked" }, false, 409),
  }), (error) => error.status === 409 && /locked/.test(error.message));
});

test("prediction context follows cycle, innings, and legal over boundaries", () => {
  assert.equal(getPredictionContext(match(7)).over, 2);
  assert.equal(getPredictionContext(match(7)).key, "demo:3:2:2");
  assert.equal(getPredictionContext(match(0, { cycleId: 4 })).key, "demo:4:2:0");
  assert.equal(getPredictionContext(match(120)).locked, true);
});

test("unauthenticated users are told to sign in and cannot be prediction eligible", () => {
  assert.equal(getPredictionAccess(null, getPredictionContext(match())), "login-required");
  assert.equal(getPredictionAccess({ token: "token" }, null), "unavailable");
  assert.equal(getPredictionAccess({ token: "token" }, getPredictionContext(match(120))), "locked");
});

test("leaderboard API reads persisted response and handles empty or failed responses", async () => {
  let path;
  const rows = await readLeaderboard("demo", async (id) => fetchLeaderboard(id, {
    fetchImpl: async (url) => { path = url; return response({ leaderboard: [{ rank: 1, name: "Fan", totalPoints: 10, exactPredictions: 1, adjacentPredictions: 0 }] }); },
  }));
  assert.equal(path, "http://localhost:5000/api/matches/demo/leaderboard");
  assert.equal(rows[0].exactPredictions, 1);
  assert.deepEqual(await readLeaderboard("demo", async () => ({ leaderboard: [] })), []);
  await assert.rejects(() => readLeaderboard("demo", async () => { throw new Error("network down"); }), /network down/);
});

test("leaderboard exposes loading, success, empty and error display states", () => {
  assert.equal(getLeaderboardState({ loading: true, error: "", rows: [] }), "loading");
  assert.equal(getLeaderboardState({ loading: false, error: "", rows: [{ rank: 1 }] }), "ready");
  assert.equal(getLeaderboardState({ loading: false, error: "", rows: [] }), "empty");
  assert.equal(getLeaderboardState({ loading: false, error: "offline", rows: [] }), "error");
});
