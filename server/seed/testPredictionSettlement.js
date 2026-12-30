import test from "node:test";
import assert from "node:assert/strict";
import Ball from "../models/Ball.js";
import Match from "../models/Match.js";
import Prediction from "../models/Prediction.js";
import { evaluateCompletedOver, getLeaderboard, recoverPendingPredictionSettlements } from "../services/predictionService.js";

test("partial final over is settled from stored balls and retries update only unevaluated predictions", async () => {
  const originals = { ballFind: Ball.find, matchFindOne: Match.findOne, predictionFind: Prediction.find, bulkWrite: Prediction.bulkWrite };
  const rows = [{ _id: "p1", bucket: "6-10", isEvaluated: false }];
  let writes = 0;
  Ball.find = () => ({ lean: async () => [
    { totalRuns: 3, extraType: null }, { totalRuns: 2, extraType: null },
    { totalRuns: 2, extraType: null },
  ] });
  Match.findOne = () => ({ select: () => ({ lean: async () => ({ innings: [{ inningsNumber: 2, status: "completed" }] }) }) });
  Prediction.find = () => {
    const query = { select: () => query, lean: async () => rows.filter((item) => !item.isEvaluated) };
    return query;
  };
  Prediction.bulkWrite = async (operations) => {
    writes += 1;
    assert.deepEqual(operations[0].updateOne.filter, { _id: "p1", cycleId: 4, isEvaluated: false });
    rows[0].isEvaluated = true;
    rows[0].points = operations[0].updateOne.update.$set.points;
  };
  try {
    const first = await evaluateCompletedOver({ matchId: "demo", cycleId: 4, innings: 2, over: 3, allowPartial: true });
    assert.equal(first.evaluated, true);
    assert.equal(first.actualRuns, 7);
    assert.equal(rows[0].points, 10);
    const second = await evaluateCompletedOver({ matchId: "demo", cycleId: 4, innings: 2, over: 3, allowPartial: true });
    assert.equal(second.predictionsEvaluated, 0);
    assert.equal(writes, 1);
  } finally {
    Ball.find = originals.ballFind;
    Match.findOne = originals.matchFindOne;
    Prediction.find = originals.predictionFind;
    Prediction.bulkWrite = originals.bulkWrite;
  }
});

test("recovery retries completed unsettled prediction contexts and leaderboard filters current cycle", async () => {
  const originalFind = Prediction.find;
  const originalMatchFindOne = Match.findOne;
  const originalAggregate = Prediction.aggregate;
  const originalBallFind = Ball.find;
  Prediction.find = () => ({ select: () => ({ lean: async () => [] }) });
  Match.findOne = () => ({ lean: async () => ({ cycleId: 7 }) });
  let aggregatePipeline;
  Prediction.aggregate = async (pipeline) => { aggregatePipeline = pipeline; return []; };
  Ball.find = () => ({ lean: async () => [] });
  try {
    await recoverPendingPredictionSettlements("demo");
    await getLeaderboard("demo");
    assert.deepEqual(aggregatePipeline[0].$match, { matchId: "demo", cycleId: 7, isEvaluated: true });
  } finally {
    Prediction.find = originalFind;
    Match.findOne = originalMatchFindOne;
    Prediction.aggregate = originalAggregate;
    Ball.find = originalBallFind;
  }
});
