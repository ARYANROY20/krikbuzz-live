import Match from "../models/Match.js";
import { randomUUID } from "node:crypto";
import { processBall } from "./ballEngine.js";
import { buildInitialInnings, getCurrentInningsDoc } from "./matchHelpers.js";
import { startNextMatchCycle } from "./matchCycles.js";
import {
  broadcastBall,
  broadcastCommentary,
  broadcastInningsTransition,
  broadcastMatchComplete,
} from "./websocket.js";
import { evaluateCompletedOver } from "./predictionService.js";
import {
  generateAndPersistCommentary,
  getCommentaryFailureDiagnostic,
  shouldGenerateCommentary,
} from "./commentaryService.js";

const simulatorHandles = new Map();

const teamPlayers = {
  India: ["Rohit Sharma", "Virat Kohli", "Shubman Gill", "KL Rahul", "Suryakumar Yadav", "Hardik Pandya"],
  Australia: ["Mitchell Starc", "Pat Cummins", "Josh Hazlewood", "Adam Zampa", "Glenn Maxwell", "Travis Head"],
};
const fallbackBatters = ["Opening Batter", "No. 3 Batter", "Middle Order Batter"];
const fallbackBowlers = ["Pace Bowler", "Spin Bowler"];
const outcomes = [
  { runs: 0, probability: 27 }, { runs: 1, probability: 25 },
  { runs: 2, probability: 10 }, { runs: 3, probability: 2 },
  { runs: 4, probability: 18 }, { runs: 6, probability: 10 },
  { extras: 1, extraType: "wide", probability: 3 },
  { extras: 1, extraType: "no-ball", probability: 2 },
  { runs: 0, isWicket: true, wicketType: "bowled", probability: 3 },
];

const randomItem = (items) => items[Math.floor(Math.random() * items.length)];
const generateDelivery = (battingTeam, bowlingTeam) => {
  const batters = teamPlayers[battingTeam] ?? fallbackBatters;
  const bowlers = teamPlayers[bowlingTeam] ?? fallbackBowlers;
  const pick = Math.random() * 100;
  let total = 0;
  let result = outcomes[0];
  for (const outcome of outcomes) {
    total += outcome.probability;
    if (pick < total) { result = outcome; break; }
  }
  return { batter: randomItem(batters), bowler: randomItem(bowlers), ...result };
};

const safeErrorMessage = (error) => String(error?.message ?? "unknown error")
  .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[redacted]")
  .replace(/(password|passwd|pwd|token|secret)=([^&\s]+)/gi, "$1=[redacted]");

// Called only by the production simulator after processBall has committed.
// The generation and persistence work is deliberately detached from the tick.
export const broadcastBallAndQueueCommentary = (
  ball,
  {
    broadcast = broadcastBall,
    generate = generateAndPersistCommentary,
    broadcastGenerated = broadcastCommentary,
    logger = console,
    scoreboard = null,
  } = {},
) => {
  broadcast(ball.matchId, ball);
  if (!shouldGenerateCommentary(ball, scoreboard)) return;
  Promise.resolve()
    .then(() => generate(ball, { scoreboard }))
    .then((saved) => {
      if (!saved) return;
      broadcastGenerated(ball.matchId, {
        cycleId: ball.cycleId,
        seq: ball.seq,
        commentary: {
          text: saved.text,
          createdAt: new Date(saved.createdAt).toISOString(),
        },
      });
    })
    .catch((error) => {
      // Log only allowlisted diagnostic fields; never provider bodies or request content.
      try {
        logger.error?.("Commentary background job failed:", getCommentaryFailureDiagnostic(error));
      } catch {
        // A logging failure must not create another rejected background promise.
      }
    });
};

export const claimSimulatorLease = async (matchId, token) => {
  const now = new Date();
  const claimed = await Match.findOneAndUpdate(
    {
      matchId,
      $or: [
        { simulatorLeaseToken: token },
        { simulatorLeaseUntil: null },
        { simulatorLeaseUntil: { $exists: false } },
        { simulatorLeaseUntil: { $lte: now } },
      ],
    },
    { $set: { simulatorLeaseToken: token, simulatorLeaseUntil: new Date(now.getTime() + 15000) } },
    { returnDocument: "after" },
  ).select("matchId");
  return Boolean(claimed);
};

const releaseSimulatorLease = async (matchId, token) => {
  await Match.updateOne(
    { matchId, simulatorLeaseToken: token },
    { $set: { simulatorLeaseToken: null, simulatorLeaseUntil: null } },
  );
};

const ensureDemoMatch = async (matchId) => {
  let match = await Match.findOne({ matchId });
  if (match) return match;
  const teamA = { name: "India", shortName: "IND" };
  const teamB = { name: "Australia", shortName: "AUS" };
  try {
    match = await Match.create({
      matchId,
      format: "T20",
      maxOvers: 20,
      teamA,
      teamB,
      status: "live",
      currentInnings: 1,
      innings: buildInitialInnings({ format: "T20", teamAName: teamA.name, teamBName: teamB.name }),
    });
    return match;
  } catch (error) {
    if (error.code !== 11000) throw error;
    return Match.findOne({ matchId });
  }
};

// One in-process simulator per externally visible match ID. The returned stop
// function is idempotent; an in-flight transaction may finish before shutdown.
export const startMatchSimulator = (matchId = "demo", intervalMs = 2500, options = {}) => {
  const existing = simulatorHandles.get(matchId);
  if (existing) return existing.stop;

  let resolveStopped;
  const stoppedPromise = new Promise((resolve) => { resolveStopped = resolve; });
  const handle = { stopped: false, timer: null, inFlight: false, stop: null };
  const leaseToken = randomUUID();
  const deliveryGenerator = options.deliveryGenerator ?? generateDelivery;
  const log = options.logger ?? console;
  const schedule = (delay = intervalMs) => {
    if (!handle.stopped) handle.timer = setTimeout(tick, delay);
  };
  const stop = async () => {
    if (!handle.stopped) {
      handle.stopped = true;
      clearTimeout(handle.timer);
      if (!handle.inFlight) {
        try {
          await releaseSimulatorLease(matchId, leaseToken);
        } catch (error) {
          log.error?.("Simulator lease release failed:", safeErrorMessage(error));
        } finally {
          simulatorHandles.delete(matchId);
          resolveStopped();
        }
      }
    }
    if (handle.inFlight) await stoppedPromise;
    else if (handle.stopped) await stoppedPromise;
    log.info?.(`Stopped simulator for match: ${matchId}`);
  };
  handle.stop = stop;
  simulatorHandles.set(matchId, handle);

  const tick = async () => {
    if (handle.stopped) return;
    handle.inFlight = true;
    let retryDelay = intervalMs;
    try {
      let match = await ensureDemoMatch(matchId);
      if (!await claimSimulatorLease(matchId, leaseToken)) {
        retryDelay = Math.min(Math.max(intervalMs, 1000) * 2, 10000);
        return;
      }
      if (match.status === "completed") {
        await startNextMatchCycle(matchId);
        match = await Match.findOne({ matchId });
        log.info?.(`Started cycle ${match.cycleId} for ${matchId}; sequence continues at ${match.lastSeq}`);
      }
      if (match.status !== "live") throw new Error(`Match is ${match.status}; simulator requires a live match`);

      const activeInnings = getCurrentInningsDoc(match);
      if (!activeInnings) throw new Error("Active innings is unavailable");
      const delivery = deliveryGenerator(activeInnings.battingTeam, activeInnings.bowlingTeam, match);
      const result = await processBall(matchId, { ...delivery, innings: match.currentInnings });

      // The committed ball is broadcast with persisted seq, cycle, and innings.
      broadcastBallAndQueueCommentary(result.ball, {
        broadcast: (ballMatchId, ball) => broadcastBall(ballMatchId, ball),
        scoreboard: result.scoreboard,
      });
      if (result.ball.ball === 6 && result.scoreboard.legalBalls % 6 === 0) {
        evaluateCompletedOver({
          matchId,
          cycleId: result.matchState.cycleId,
          innings: result.ball.innings,
          over: result.ball.over,
        }).catch((error) => log.error?.("Prediction evaluation error:", safeErrorMessage(error)));
      }
      if (result.inningsTransition) broadcastInningsTransition(matchId, result.inningsTransition);
      if (result.matchCompleted) {
        broadcastMatchComplete(matchId, {
          seq: result.ball.seq,
          cycleId: result.matchState.cycleId,
          status: result.matchState.status,
          winner: result.matchState.winner,
          result: result.matchState.result,
          target: result.matchState.target,
          completionReason: result.scoreboard.completionReason,
          innings: result.matchState.innings,
        });
        log.info?.(`Cycle ${result.matchState.cycleId} completed for ${matchId}: ${result.matchState.result ?? "no result"}`);
      }
    } catch (error) {
      log.error?.(`Simulator error for ${matchId}:`, safeErrorMessage(error));
      // Retry transient database errors with capped backoff. State errors are
      // retried too, allowing an operator or another process to restore live state.
      retryDelay = Math.min(Math.max(intervalMs, 1000) * 2, 10000);
    } finally {
      handle.inFlight = false;
      if (handle.stopped) {
        try {
          await releaseSimulatorLease(matchId, leaseToken);
        } catch (error) {
          log.error?.("Simulator lease release failed:", safeErrorMessage(error));
        } finally {
          simulatorHandles.delete(matchId);
          resolveStopped();
        }
      }
      else schedule(retryDelay);
    }
  };

  schedule(intervalMs);
  log.info?.(`Starting simulator for match: ${matchId} (${intervalMs}ms interval)`);
  return stop;
};

export const isMatchSimulatorRunning = (matchId) => simulatorHandles.has(matchId);

export const stopMatchSimulator = async (matchId) => {
  const handle = simulatorHandles.get(matchId);
  if (!handle) return false;
  await handle.stop();
  return true;
};
