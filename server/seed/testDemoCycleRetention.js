import assert from "node:assert/strict";
import mongoose from "mongoose";
import Ball from "../models/Ball.js";
import Commentary from "../models/Commentary.js";
import CommentaryJob from "../models/CommentaryJob.js";
import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";
import User from "../models/User.js";
import { getBalls } from "../controllers/ballController.js";
import { startNextMatchCycle } from "../services/matchCycles.js";
import { buildInitialInnings } from "../services/matchHelpers.js";

const testUri = process.env.TEST_MONGODB_URI;
if (!testUri) throw new Error("TEST_MONGODB_URI must point to a dedicated test database");
const databaseName = new URL(testUri).pathname.replace(/^\//, "");
if (!/test/i.test(databaseName) || /prod/i.test(databaseName) || testUri === process.env.MONGODB_URI) {
  throw new Error("Refusing demo retention test: TEST_MONGODB_URI must name a separate test database");
}

let connected = false;
let createdDemo = false;
let createdOtherMatch = false;
let createdUser;
try {
  await mongoose.connect(testUri, { serverSelectionTimeoutMS: 10_000 });
  connected = true;
  assert.equal(await Match.exists({ matchId: "demo" }), null, "test database must not already contain demo match");

  await Match.create({
    matchId: "demo",
    cycleId: 1,
    lastSeq: 40,
    format: "T20",
    maxOvers: 20,
    teamA: { name: "Demo Alpha", shortName: "DA" },
    teamB: { name: "Demo Beta", shortName: "DB" },
    status: "upcoming",
    innings: buildInitialInnings({ format: "T20", teamAName: "Demo Alpha", teamBName: "Demo Beta" }),
  });
  createdDemo = true;
  const otherMatchId = `retention-other-${process.pid}`;
  await Match.create({
    matchId: otherMatchId,
    format: "T20",
    maxOvers: 20,
    teamA: { name: "Other Alpha", shortName: "OA" },
    teamB: { name: "Other Beta", shortName: "OB" },
    status: "live",
    innings: buildInitialInnings({ format: "T20", teamAName: "Other Alpha", teamBName: "Other Beta" }),
  });
  createdOtherMatch = true;
  createdUser = await User.create({ name: "Retention Test", email: `retention-${process.pid}@example.test`, password: "test-only" });

  const delivery = (matchId, cycleId, seq) => ({
    matchId, cycleId, seq, innings: 1, over: 0, ball: 1,
    batter: "Test batter", bowler: "Test bowler", runs: 0, extras: 0,
    extraType: null, totalRuns: 0, isWicket: false, wicketType: null,
  });
  const addCycleData = async (matchId, cycleId, seq) => {
    await Ball.create(delivery(matchId, cycleId, seq));
    await Commentary.create({ matchId, cycleId, seq, text: `Cycle ${cycleId} test line` });
    await CommentaryJob.create({ matchId, cycleId, seq, delivery: delivery(matchId, cycleId, seq) });
  };

  await addCycleData("demo", 1, 1);
  await addCycleData(otherMatchId, 1, 1);
  assert.equal(await startNextMatchCycle("demo"), 2);
  assert.equal(await Ball.countDocuments({ matchId: "demo", cycleId: 1 }), 1, "cycle 1 is the previous cycle after cycle 2 starts");

  await addCycleData("demo", 2, 41);
  const match = await Match.findOne({ matchId: "demo" });
  match.status = "completed";
  await match.save();
  assert.equal(await startNextMatchCycle("demo"), 3);

  for (const Model of [Ball, Commentary, CommentaryJob]) {
    assert.equal(await Model.countDocuments({ matchId: "demo", cycleId: 1 }), 0, `old demo cycle removed from ${Model.modelName}`);
    assert.equal(await Model.countDocuments({ matchId: "demo", cycleId: 2 }), 1, `previous demo cycle kept in ${Model.modelName}`);
  }
  await addCycleData("demo", 3, 42);
  for (const Model of [Ball, Commentary, CommentaryJob]) {
    assert.equal(await Model.countDocuments({ matchId: "demo", cycleId: 3 }), 1, `current demo cycle retained in ${Model.modelName}`);
    assert.equal(await Model.countDocuments({ matchId: otherMatchId }), 1, `other match retained in ${Model.modelName}`);
  }

  const currentMatch = await Match.findOne({ matchId: "demo" }).lean();
  assert.equal(currentMatch.lastSeq, 40, "cycle transition does not reset global sequence");
  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await getBalls({ params: { id: "demo" }, query: {} }, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.balls.map(({ cycleId }) => cycleId), [2, 3], "replay returns retained previous and current cycles");
  assert.ok(await MatchCycle.exists({ matchId: "demo", cycleId: 1 }), "cycle summaries remain archived for the API");
  assert.ok(await User.findById(createdUser._id), "retention leaves users intact");
  console.log("PASS demo cycle retention, replay API, sequence continuity, and scope isolation");
} finally {
  if (connected) {
    await Promise.all([
      ...(createdDemo ? [Match.deleteOne({ matchId: "demo" }), MatchCycle.deleteMany({ matchId: "demo" }), Ball.deleteMany({ matchId: "demo" }), Commentary.deleteMany({ matchId: "demo" }), CommentaryJob.deleteMany({ matchId: "demo" })] : []),
      ...(createdOtherMatch ? [
        Match.deleteOne({ matchId: `retention-other-${process.pid}` }),
        Ball.deleteMany({ matchId: `retention-other-${process.pid}` }),
        Commentary.deleteMany({ matchId: `retention-other-${process.pid}` }),
        CommentaryJob.deleteMany({ matchId: `retention-other-${process.pid}` }),
      ] : []),
      ...(createdUser ? [User.deleteOne({ _id: createdUser._id })] : []),
    ]);
    await mongoose.disconnect();
  }
}
