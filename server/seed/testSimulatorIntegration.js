import assert from "node:assert/strict";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { createServer } from "node:http";
import WebSocket from "ws";
import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";
import Ball from "../models/Ball.js";
import Prediction from "../models/Prediction.js";
import { buildInitialInnings } from "../services/matchHelpers.js";
import { submitPrediction } from "../services/predictionService.js";
import { startMatchSimulator, isMatchSimulatorRunning, claimSimulatorLease } from "../services/matchSimulator.js";
import { initializeWebSocket } from "../services/websocket.js";

dotenv.config();
const matchId = `simtest-${new Date().toISOString().replace(/[-:.TZ]/g, "")}-${process.pid}`;
const waitFor = async (predicate, timeoutMs = 15000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error("Timed out waiting for simulator integration condition");
};

let connected = false;
let server;
let wss;
let socket;
let stop;
try {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not configured");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  connected = true;
  await mongoose.connection.db.admin().command({ ping: 1 });

  const teamA = { name: "Simulator Alpha", shortName: "SA" };
  const teamB = { name: "Simulator Beta", shortName: "SB" };
  await Match.create({
    matchId,
    format: "T20",
    maxOvers: 1,
    teamA,
    teamB,
    status: "live",
    currentInnings: 1,
    innings: buildInitialInnings({ format: "T20", teamAName: teamA.name, teamBName: teamB.name }),
  });
  console.log(`SIMULATOR_TEST_MATCH_ID ${matchId}`);

  const testUserId = new mongoose.Types.ObjectId();
  const oldCyclePrediction = await submitPrediction({ matchId, userId: testUserId, innings: 1, over: 0, bucket: "0-5" });

  server = createServer();
  wss = initializeWebSocket(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const events = [];
  socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws?matchId=${matchId}&since=0`);
  socket.on("message", (data) => { try { events.push(JSON.parse(data.toString())); } catch {} });
  await waitFor(() => events.some((event) => event.type === "connected"));

  const fixedDelivery = () => ({ batter: "Test Batter", bowler: "Test Bowler", runs: 0 });
  stop = startMatchSimulator(matchId, 60, { deliveryGenerator: fixedDelivery, logger: { info() {}, error: console.error } });
  assert.equal(isMatchSimulatorRunning(matchId), true);
  const duplicateStop = startMatchSimulator(matchId, 60, { deliveryGenerator: fixedDelivery, logger: { info() {}, error() {} } });
  assert.equal(duplicateStop, stop);
  await waitFor(async () => await Match.findOne({ matchId, simulatorLeaseToken: { $ne: null } }).lean());
  assert.equal(await claimSimulatorLease(matchId, "competing-simulator-test"), false);

  const firstBallTime = Date.now();
  const firstBall = await waitFor(() => events.find((event) => event.type === "ball"));
  assert.ok(Date.now() - firstBallTime < 3000);
  assert.equal(firstBall.ball.innings, 1);
  assert.equal(firstBall.ball.cycleId, 1);
  const updated = await Match.findOne({ matchId }).lean();
  assert.equal(updated.innings[0].legalBalls, 1);
  console.log("PASS startup, first delivery under 3s, scoreboard, WebSocket broadcast, and duplicate prevention");

  await waitFor(() => events.some((event) => event.type === "innings_transition" && event.fromInnings === 1));
  await waitFor(() => Match.findOne({ matchId, cycleId: 2, status: "live" }).lean());
  const cycleTwoBall = await waitFor(() => events.find((event) => event.type === "ball" && event.ball.cycleId === 2));
  const current = await Match.findOne({ matchId }).lean();
  assert.ok(current.lastSeq >= 13);
  const completedCycle = await MatchCycle.findOne({ matchId, cycleId: 1 }).lean();
  assert.equal(completedCycle.finalSeq, 12);
  assert.ok(events.some((event) => event.type === "match_completed" && event.cycleId === 1));
  assert.equal(cycleTwoBall.seq, 13);
  assert.equal((await Prediction.findById(oldCyclePrediction._id).lean()).cycleId, 1);
  const sameUserNextCycle = await Prediction.create({
    matchId,
    cycleId: 2,
    userId: testUserId,
    innings: 1,
    over: 0,
    bucket: "0-5",
  });
  assert.equal(sameUserNextCycle.cycleId, 2);
  console.log("PASS innings transition, completion, persisted cycle history, and globally continuous sequence");

  const balls = await Ball.find({ matchId }).sort({ seq: 1 }).lean();
  assert.deepEqual(balls.slice(0, 13).map((ball) => ball.seq), Array.from({ length: 13 }, (_, index) => index + 1));
  assert.equal(balls[12].cycleId, 2);

  // Replay from the beginning still includes prior-cycle balls in seq order.
  const replayEvents = [];
  const replaySocket = new WebSocket(`ws://127.0.0.1:${address.port}/ws?matchId=${matchId}&since=0`);
  replaySocket.on("message", (data) => { try { replayEvents.push(JSON.parse(data.toString())); } catch {} });
  await waitFor(() => replayEvents.some((event) => event.type === "connected"));
  const replayed = replayEvents.filter((event) => event.type === "ball");
  assert.ok(replayed.some((event) => event.seq === 1 && event.ball.cycleId === 1));
  assert.ok(replayed.some((event) => event.seq === 13 && event.ball.cycleId === 2));
  replaySocket.close();
  console.log("PASS historical balls remain queryable and replayable across cycles");

  // Existing cycle-one predictions are not selected while cycle two has no prediction.
  assert.equal(await Prediction.countDocuments({ matchId, cycleId: 2 }), 1);
  console.log("PASS prediction records are partitioned by cycle");

  await stop();
  const stoppedAtSeq = (await Match.findOne({ matchId }).lean()).lastSeq;
  await new Promise((resolve) => setTimeout(resolve, 180));
  assert.equal((await Match.findOne({ matchId }).lean()).lastSeq, stoppedAtSeq);
  assert.equal(isMatchSimulatorRunning(matchId), false);
  console.log("PASS graceful simulator shutdown");
  console.log(`PRESERVED_SIMULATOR_TEST_MATCH ${matchId}`);
} catch (error) {
  const safe = String(error?.message ?? "unknown error").replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[redacted]");
  console.error(`SIMULATOR_INTEGRATION_FAILURE ${error?.name ?? "Error"}: ${safe}`);
  process.exitCode = 1;
} finally {
  if (stop) await stop();
  socket?.close();
  if (wss) await new Promise((resolve) => wss.close(resolve));
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  if (connected) await mongoose.disconnect();
}
