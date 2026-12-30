import mongoose from "mongoose";
import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";
import Ball from "../models/Ball.js";
import Commentary from "../models/Commentary.js";
import CommentaryJob from "../models/CommentaryJob.js";
import { buildInitialInnings } from "./matchHelpers.js";

export const startNextMatchCycle = async (matchId) => {
  const session = await mongoose.startSession();

  try {
    let nextCycle;
    await session.withTransaction(async () => {
      const match = await Match.findOne({ matchId }).session(session);
      if (!match) throw new Error("Match not found");
      const activeInnings = match.innings.find((item) => item.inningsNumber === match.currentInnings);
      const inningsAlreadyComplete = activeInnings && (
        activeInnings.status === "completed" ||
        activeInnings.wickets >= 10 ||
        (match.maxOvers !== null && activeInnings.legalBalls >= match.maxOvers * 6) ||
        (activeInnings.target !== null && activeInnings.runs >= activeInnings.target)
      );
      if (match.status !== "completed" && !(match.matchId === "demo" && (match.status === "upcoming" || inningsAlreadyComplete))) {
        throw new Error("Match is not ready for a new cycle");
      }

      await MatchCycle.create([{
        cycleId: match.cycleId ?? 1,
        matchId,
        status: "completed",
        winner: match.winner ?? null,
        result: match.result ?? (match.status === "completed" ? null : "Cycle restarted after demo state recovery"),
        innings: match.innings.map((innings) => innings.toObject?.() ?? innings),
        startedAt: match.cycleStartedAt ?? match.createdAt,
        completedAt: new Date(),
        finalSeq: match.lastSeq,
      }], { session });

      match.cycleId = (match.cycleId ?? 1) + 1;
      match.cycleStartedAt = new Date();
      match.innings = buildInitialInnings({
        format: match.format,
        teamAName: match.teamA.name,
        teamBName: match.teamB.name,
      });
      match.currentInnings = 1;
      match.status = "live";
      match.target = null;
      match.winner = null;
      match.result = null;
      match.runs = 0;
      match.wickets = 0;
      match.legalBalls = 0;
      // Keep lastSeq and predictionVersion: ball history is global and the
      // version remains a transaction coordination field.
      match.predictionVersion += 1;
      match.markModified("innings");
      await match.save({ session });
      nextCycle = match.cycleId;

      // Keep the active and immediately previous demo cycles replayable. This
      // is deliberately restricted to the demo match and leaves global seq
      // untouched so new deliveries continue the match-wide sequence.
      if (matchId === "demo") {
        const olderThanPreviousCycle = { $lt: nextCycle - 1 };
        const cycleFilter = {
          matchId: "demo",
          ...(nextCycle - 1 > 1
            ? { $or: [{ cycleId: olderThanPreviousCycle }, { cycleId: { $exists: false } }] }
            : { cycleId: olderThanPreviousCycle }),
        };
        await Ball.deleteMany(cycleFilter, { session });
        await Commentary.deleteMany(cycleFilter, { session });
        await CommentaryJob.deleteMany(cycleFilter, { session });
      }
    });
    return nextCycle;
  } finally {
    await session.endSession();
  }
};

