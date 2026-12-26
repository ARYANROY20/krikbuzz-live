import test from "node:test";
import assert from "node:assert/strict";
import { createMyPredictionController } from "../controllers/predictionController.js";

const harness = ({ match = { matchId: "demo", cycleId: 4, currentInnings: 2 }, prediction = null } = {}) => {
  const calls = [];
  const MatchModel = { findOne: (query) => ({ lean: async () => { calls.push(["match", query]); return match; } }) };
  const PredictionModel = { findOne: (query) => ({ lean: async () => { calls.push(["prediction", query]); return prediction; } }) };
  const controller = createMyPredictionController({ MatchModel, PredictionModel });
  const req = { params: { id: "demo" }, query: { cycleId: "4", innings: "2", over: "3" }, user: { _id: "user-id" } };
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(payload) { this.payload = payload; return this; } };
  return { controller, req, res, calls };
};

test("returns only the authenticated user's prediction for active cycle and innings", async () => {
  const prediction = { bucket: "6-10" };
  const h = harness({ prediction });
  await h.controller(h.req, h.res);
  assert.equal(h.res.statusCode, 200);
  assert.equal(h.res.payload.prediction, prediction);
  assert.deepEqual(h.calls[1][1], { matchId: "demo", cycleId: 4, userId: "user-id", innings: 2, over: 3 });
});

test("returns null when user has not predicted", async () => {
  const h = harness();
  await h.controller(h.req, h.res);
  assert.equal(h.res.payload.prediction, null);
});

test("rejects stale cycle or innings contexts", async () => {
  const h = harness();
  h.req.query.cycleId = "3";
  await h.controller(h.req, h.res);
  assert.equal(h.res.statusCode, 409);
  assert.equal(h.calls.length, 1);
});

test("rejects malformed query and missing match safely", async () => {
  const invalid = harness();
  invalid.req.query.over = "-1";
  await invalid.controller(invalid.req, invalid.res);
  assert.equal(invalid.res.statusCode, 400);
  const missing = harness({ match: null });
  await missing.controller(missing.req, missing.res);
  assert.equal(missing.res.statusCode, 404);
});

test("reports database read failures without exposing internals", async () => {
  const h = harness();
  h.controller = createMyPredictionController({ MatchModel: { findOne: () => ({ lean: async () => { throw new Error("private detail"); } }) }, PredictionModel: {} });
  await h.controller(h.req, h.res);
  assert.equal(h.res.statusCode, 500);
  assert.equal(h.res.payload.message, "Server error while fetching prediction");
});
