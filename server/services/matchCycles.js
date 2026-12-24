import mongoose from "mongoose";
import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";
import { buildInitialInnings } from "./matchHelpers.js";

export const startNextMatchCycle = async (matchId) => {
  const session = await mongoose.startSession();

  try {
    let nextCycle;
    await session.withTransaction(async () => {
      const match = await Match.findOne({ matchId }).session(session);
      if (!match) throw new Error("Match not found");
      if (match.status !== "completed") throw new Error("Match is not completed");

      await MatchCycle.create([{
        cycleId: match.cycleId ?? 1,
        matchId,
        status: match.status,
        winner: match.winner ?? null,
        result: match.result ?? null,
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
    });
    return nextCycle;
  } finally {
    await session.endSession();
  }
};

