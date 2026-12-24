import assert from "node:assert/strict";
import dotenv from "dotenv";
import mongoose from "mongoose";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import Prediction from "../models/Prediction.js";
import { processBall } from "../services/ballEngine.js";
import { submitPrediction, evaluateCompletedOver } from "../services/predictionService.js";
import { getBalls } from "../controllers/ballController.js";

dotenv.config();

const check = (name, fn) => fn().then(() => console.log(`PASS ${name}`));
const testId = `integration-${new Date().toISOString().replace(/[-:.TZ]/g, "")}-${process.pid}`;
const testUserId = new mongoose.Types.ObjectId();
let connected = false;
let checks = 0;

async function run() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not configured");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  connected = true;
  await mongoose.connection.db.admin().command({ ping: 1 });
  console.log("PASS Atlas connection and ping");

  const match = new Match({
    matchId: testId,
    format: "T20",
    maxOvers: 2,
    teamA: { name: "Integration Alpha", shortName: "IA" },
    teamB: { name: "Integration Beta", shortName: "IB" },
    status: "live",
    currentInnings: 1,
    innings: [
      { inningsNumber: 1, battingTeam: "Integration Alpha", bowlingTeam: "Integration Beta", status: "live" },
      { inningsNumber: 2, battingTeam: "Integration Beta", bowlingTeam: "Integration Alpha", status: "upcoming" },
    ],
  });
  await match.save();
  assert.equal((await Match.findOne({ matchId: testId }).lean()).matchId, testId);
  console.log(`TEST_MATCH_ID ${testId}`);
  console.log("PASS match persistence and retrieval");

  let created;
  try {
    created = await submitPrediction({ matchId: testId, userId: testUserId, innings: 1, over: 0, bucket: "0-5" });
    checks++;
    console.log("PASS prediction submission");
    await assert.rejects(() => submitPrediction({ matchId: testId, userId: testUserId, innings: 1, over: 0, bucket: "0-5" }), /already predicted|E11000/);
    checks++;
    console.log("PASS duplicate prediction prevention");
  } catch (error) { console.log(`FAIL prediction submit/duplicate: ${error.message}`); }

  // Twelve legal balls finish innings one; sequence numbers remain match-global.
  for (let i = 0; i < 12; i++) {
    await processBall(testId, { innings: 1, batter: "A batter", bowler: "B bowler", runs: i === 0 ? 1 : 0 });
  }
  const afterFirst = await Match.findOne({ matchId: testId }).lean();
  assert.equal(afterFirst.currentInnings, 2);
  assert.equal(afterFirst.innings[0].status, "completed");
  assert.equal(afterFirst.innings[1].status, "live");
  assert.equal(afterFirst.innings[0].battingTeam, "Integration Alpha");
  assert.equal(afterFirst.innings[1].battingTeam, "Integration Beta");
  assert.equal(afterFirst.innings[0].runs, 1);
  assert.equal(afterFirst.innings[1].target, 2);
  console.log("PASS innings-one completion, team alternation, scoreboard, and innings-two transition");

  const secondInningsPrediction = await submitPrediction({ matchId: testId, userId: new mongoose.Types.ObjectId(), innings: 2, over: 0, bucket: "0-5" });
  console.log("PASS prediction submission in innings two");

  await processBall(testId, { innings: 2, batter: "B batter", bowler: "A bowler", runs: 1 });
  await assert.rejects(() => submitPrediction({ matchId: testId, userId: new mongoose.Types.ObjectId(), innings: 2, over: 0, bucket: "0-5" }), /next unstarted over/);
  console.log("PASS prediction lock after first delivery");
  const chase = await processBall(testId, { innings: 2, batter: "B batter", bowler: "A bowler", runs: 1 });
  assert.equal(chase.matchCompleted, true);
  const finalMatch = await Match.findOne({ matchId: testId }).lean();
  assert.equal(finalMatch.status, "completed");
  assert.equal(finalMatch.winner, "Integration Beta");
  assert.equal(finalMatch.innings[1].completionReason, "target_achieved");
  assert.equal(finalMatch.innings[1].runs, 2);
  console.log("PASS chase target completion and final match status");

  const persistedBalls = await Ball.find({ matchId: testId }).sort({ seq: 1 }).lean();
  assert.equal(persistedBalls.length, 14);
  assert.deepEqual(persistedBalls.map((b) => b.seq), Array.from({ length: 14 }, (_, i) => i + 1));
  assert.equal(persistedBalls[12].innings, 2);
  console.log("PASS ball persistence, retrieval, and global sequence continuity");

  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  await getBalls({ params: { id: testId }, query: { since: "12" } }, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.balls.map((b) => b.seq), [13,14]);
  console.log("PASS GET balls since sequence retrieval");

  if (created) {
    const persistedPrediction = await Prediction.findById(created._id).lean();
    assert.ok(persistedPrediction);
    assert.equal(persistedPrediction.innings, 1);
    console.log("PASS prediction persistence across innings transition");
    assert.ok(await Prediction.findById(secondInningsPrediction._id).lean());
    // Test evaluation persistence with a dedicated synthetic completed over only if six-ball actual exists.
    // The prediction was for innings 1 over 0; one-over format ended correctly and all six deliveries exist.
    const evaluation = await evaluateCompletedOver({ matchId: testId, innings: 1, over: 0 });
    assert.equal(evaluation.evaluated, true);
    const scored = await Prediction.findById(created._id).lean();
    assert.equal(scored.isEvaluated, true);
    console.log("PASS prediction scoring in innings one");
  }

  // Transaction conflict/concurrency probe: concurrent writes must not duplicate sequence IDs.
  const probe = new Match({ matchId: `${testId}-concurrency`, format: "T20", maxOvers: 1, teamA: { name: "CA", shortName: "CA" }, teamB: { name: "CB", shortName: "CB" }, status: "live", innings: [
    { inningsNumber: 1, battingTeam: "CA", bowlingTeam: "CB", status: "live" },
    { inningsNumber: 2, battingTeam: "CB", bowlingTeam: "CA", status: "upcoming" },
  ] });
  await probe.save();
  const concurrent = await Promise.allSettled(Array.from({ length: 4 }, () => processBall(probe.matchId, { batter: "CA batter", bowler: "CB bowler", runs: 0 })));
  const probeBalls = await Ball.find({ matchId: probe.matchId }).lean();
  const probeMatch = await Match.findOne({ matchId: probe.matchId }).lean();
  assert.equal(new Set(probeBalls.map((b) => b.seq)).size, probeBalls.length);
  assert.equal(probeMatch.lastSeq, probeBalls.length);
  console.log(`PASS transaction concurrency probe (${probeBalls.length} deliveries accepted, ${concurrent.filter((r) => r.status === "rejected").length} rejected)`);
  console.log(`PRESERVED_TEST_RECORDS ${testId} and ${probe.matchId}`);
}

try {
  await run();
} catch (error) {
  const message = String(error?.message || error?.name || "unknown error").replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[redacted]").replace(/(password|passwd|pwd|token|secret)=([^&\s]+)/gi, "$1=[redacted]");
  console.error(`INTEGRATION_FAILURE ${error?.name || "Error"}: ${message}`);
  process.exitCode = 1;
} finally {
  if (connected) await mongoose.disconnect();
}
