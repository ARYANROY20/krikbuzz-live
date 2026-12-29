import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createServer } from "node:http";
import express from "express";
import WebSocket from "ws";
import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";
import Ball from "../models/Ball.js";
import Chat from "../models/Chat.js";
import Prediction from "../models/Prediction.js";
import Commentary from "../models/Commentary.js";
import CommentaryJob from "../models/CommentaryJob.js";
import User from "../models/User.js";
import authRoutes from "../routes/authRoutes.js";
import matchRoutes from "../routes/matchRoutes.js";
import { createHealthHandler } from "../controllers/healthController.js";
import { buildInitialInnings } from "../services/matchHelpers.js";
import { startMatchSimulator } from "../services/matchSimulator.js";
import { initializeWebSocket } from "../services/websocket.js";

const uri = process.env.TEST_MONGODB_URI;
if (!uri) throw new Error("TEST_MONGODB_URI must point to a dedicated test database");
const parsedUri = new URL(uri);
const databaseName = parsedUri.pathname.replace(/^\//, "");
if (!/test/i.test(databaseName) || /prod/i.test(databaseName) || uri === process.env.MONGODB_URI) {
  throw new Error("Refusing contract test: TEST_MONGODB_URI must be a separate database whose name contains 'test'");
}

const matchId = `contract-${Date.now()}-${process.pid}`;
const waitFor = async (predicate, timeoutMs = 180_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await predicate();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for two complete cycles");
};
let server;
let wss;
let stop;
let clients = [];
let connected = 0;
process.env.JWT_SECRET ??= "contract-test-only-secret-keep-out-of-production";
const events = Array.from({ length: 50 }, () => new Map());
const arrivalTimes = new Map();

try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  await Match.create({
    matchId,
    format: "T20",
    maxOvers: 1,
    teamA: { name: "Contract Alpha", shortName: "CA" },
    teamB: { name: "Contract Beta", shortName: "CB" },
    status: "live",
    currentInnings: 1,
    innings: buildInitialInnings({ format: "T20", teamAName: "Contract Alpha", teamBName: "Contract Beta" }),
  });
  const app = express();
  app.use(express.json());
  app.get("/api/health", createHealthHandler(() => mongoose.connection.readyState));
  app.use("/api/auth", authRoutes);
  app.use("/api/matches", matchRoutes);
  server = createServer(app);
  wss = initializeWebSocket(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `ws://127.0.0.1:${server.address().port}/ws?matchId=${matchId}&since=0`;
  clients = events.map((_, clientIndex) => {
    const socket = new WebSocket(url);
    socket.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      if (message.type === "connected") connected += 1;
      if (message.type === "ball") {
        events[clientIndex].set(message.seq, message.ball);
        const times = arrivalTimes.get(message.seq) ?? new Map();
        times.set(clientIndex, Date.now());
        arrivalTimes.set(message.seq, times);
      }
    });
    return socket;
  });
  await waitFor(() => connected === 50);
  stop = startMatchSimulator(matchId, 2_000, { logger: { info() {}, error: console.error } });
  await waitFor(async () => {
    const match = await Match.findOne({ matchId }).lean();
    const highestSeen = Math.max(0, ...events[0].keys());
    return match?.cycleId >= 3 && arrivalTimes.get(highestSeen)?.size === 50;
  });
  const highestSeq = Math.max(...events[0].keys());
  const expectedSeqs = Array.from({ length: highestSeq }, (_, index) => index + 1);
  for (let clientIndex = 0; clientIndex < events.length; clientIndex += 1) {
    assert.deepEqual([...events[clientIndex].keys()].sort((a, b) => a - b), expectedSeqs);
  }
  for (const seq of expectedSeqs) {
    const arrivals = arrivalTimes.get(seq);
    assert.equal(arrivals?.size, 50, `all 50 clients received seq ${seq}`);
    assert.ok(Math.max(...arrivals.values()) - Math.min(...arrivals.values()) < 1_000, `seq ${seq} reached all clients within one second`);
  }

  clients[0].close();
  const replayBoundary = highestSeq;
  const replayTarget = await waitFor(async () => {
    const latest = await Match.findOne({ matchId }).select("lastSeq").lean();
    return latest?.lastSeq > replayBoundary ? latest.lastSeq : null;
  }, 8_000);
  const replayed = [];
  const reconnect = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?matchId=${matchId}&since=${replayBoundary}`);
  reconnect.on("message", (raw) => {
    const message = JSON.parse(raw.toString());
    if (message.type === "ball") replayed.push(message.seq);
  });
  await waitFor(() => replayed.filter((seq) => seq <= replayTarget).length === replayTarget - replayBoundary, 5_000);
  assert.deepEqual(replayed.filter((seq) => seq <= replayTarget), Array.from({ length: replayTarget - replayBoundary }, (_, index) => replayBoundary + index + 1));
  reconnect.close();
  await stop();
  stop = null;
  const saved = await Ball.find({ matchId }).sort({ seq: 1 }).lean();
  assert.deepEqual(saved.map((ball) => ball.seq), Array.from({ length: saved.length }, (_, index) => index + 1));
  assert.equal((await MatchCycle.countDocuments({ matchId, cycleId: { $in: [1, 2] } })), 2);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${baseUrl}/api/health`).then((response) => response.json());
  assert.equal(health.status, "ok");
  const matchList = await fetch(`${baseUrl}/api/matches`).then((response) => response.json());
  assert.ok(matchList.matches.some((match) => match.matchId === matchId));
  const ballsAfterZero = await fetch(`${baseUrl}/api/matches/${matchId}/balls?since=0`).then((response) => response.json());
  assert.deepEqual(ballsAfterZero.balls.map((ball) => ball.seq), saved.map((ball) => ball.seq));
  const authEmail = `${matchId}@example.test`;
  const signup = await fetch(`${baseUrl}/api/auth/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Contract Fan", email: authEmail, password: "contract-password" }) }).then((response) => response.json());
  assert.ok(signup.token && signup.user);
  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: authEmail, password: "contract-password" }) });
  const login = await loginResponse.json();
  assert.equal(loginResponse.status, 200);
  assert.ok(login.token && login.user);
  const fanCannotSimulate = await fetch(`${baseUrl}/api/matches/${matchId}/simulate`, { method: "POST", headers: { Authorization: `Bearer ${login.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) });
  assert.equal(fanCannotSimulate.status, 403);
  console.log(`PASS two complete match cycles, replayed ${highestSeq} balls, and 50 clients received each ball within 1s`);
} finally {
  if (stop) await stop();
  for (const client of clients) client.close();
  if (wss) await new Promise((resolve) => wss.close(resolve));
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await Promise.all([
    Match.deleteMany({ matchId }), MatchCycle.deleteMany({ matchId }), Ball.deleteMany({ matchId }),
    Chat.deleteMany({ matchId }), Prediction.deleteMany({ matchId }), Commentary.deleteMany({ matchId }),
    CommentaryJob.deleteMany({ matchId }), User.deleteMany({ email: `${matchId}@example.test` }),
  ]);
  await mongoose.disconnect();
}
