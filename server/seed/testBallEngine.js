import assert from "node:assert/strict";
import mongoose from "mongoose";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import { buildInitialInnings } from "../services/matchHelpers.js";
import { processBall } from "../services/ballEngine.js";

const testUri = process.env.TEST_MONGODB_URI;
if (!testUri) throw new Error("TEST_MONGODB_URI must point to a dedicated test database");
const databaseName = new URL(testUri).pathname.replace(/^\//, "");
if (!/test/i.test(databaseName) || /prod/i.test(databaseName)) {
  throw new Error("Refusing ball-engine test: TEST_MONGODB_URI must name a separate test database");
}

const matchId = `ball-engine-test-${Date.now()}-${process.pid}`;
let connected = false;
try {
  await mongoose.connect(testUri, { serverSelectionTimeoutMS: 10_000 });
  connected = true;
  await Match.create({
    matchId,
    format: "T20",
    maxOvers: 2,
    teamA: { name: "Engine Alpha", shortName: "EA" },
    teamB: { name: "Engine Beta", shortName: "EB" },
    status: "live",
    currentInnings: 1,
    innings: buildInitialInnings({ format: "T20", teamAName: "Engine Alpha", teamBName: "Engine Beta" }),
  });

  const deliveries = [
    { batter: "A batter", bowler: "B bowler", runs: 1 },
    { batter: "B batter", bowler: "B bowler", runs: 0 },
    { batter: "A batter", bowler: "B bowler", extras: 1, extraType: "wide" },
    { batter: "A batter", bowler: "B bowler", extras: 1, extraType: "no-ball" },
    { batter: "A batter", bowler: "B bowler", runs: 4 },
    { batter: "B batter", bowler: "B bowler", runs: 2 },
    { batter: "B batter", bowler: "B bowler", extras: 1, extraType: "bye" },
    { batter: "B batter", bowler: "B bowler", runs: 1 },
  ];

  for (const delivery of deliveries) {
    const result = await processBall(matchId, delivery);
    console.log(`Seq ${result.ball.seq} | ${result.ball.extraType || "normal"} | Score: ${result.scoreboard.runs}/${result.scoreboard.wickets} | Overs: ${result.scoreboard.overs}`);
  }

  const persisted = await Ball.find({ matchId }).sort({ seq: 1 }).lean();
  assert.deepEqual(persisted.map((ball) => ball.seq), deliveries.map((_, index) => index + 1));
  console.log(`PASS ball engine persisted ${persisted.length} deliveries with continuous sequence`);
} finally {
  if (connected) {
    await Promise.all([Match.deleteOne({ matchId }), Ball.deleteMany({ matchId })]);
    await mongoose.disconnect();
  }
}
