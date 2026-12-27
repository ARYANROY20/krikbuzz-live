import mongoose from "mongoose";
import Ball from "../models/Ball.js";
import CommentaryJob from "../models/CommentaryJob.js";
import Match from "../models/Match.js";
import {
  buildInitialInnings,
  formatOvers,
  getCurrentInningsDoc,
  getEffectiveMaxOvers,
  getFormatConfig,
} from "./matchHelpers.js";

const buildInningsSummary = (inningsDoc) => ({
  inningsNumber: inningsDoc.inningsNumber,
  battingTeam: inningsDoc.battingTeam,
  bowlingTeam: inningsDoc.bowlingTeam,
  runs: inningsDoc.runs,
  wickets: inningsDoc.wickets,
  legalBalls: inningsDoc.legalBalls,
  overs: formatOvers(inningsDoc.legalBalls),
  target: inningsDoc.target ?? null,
  status: inningsDoc.status,
  completionReason: inningsDoc.completionReason ?? null,
});

export const determineCompletionReason = (activeInnings, maxOvers) => {
  // Check target first so winning runs on the final ball or via extras
  // are recorded as target_achieved rather than overs_completed/all_out.
  if (
    activeInnings.target !== null &&
    activeInnings.target !== undefined &&
    activeInnings.runs >= activeInnings.target
  ) {
    return "target_achieved";
  }

  if (activeInnings.wickets >= 10) {
    return "all_out";
  }

  if (maxOvers !== null && activeInnings.legalBalls >= maxOvers * 6) {
    return "overs_completed";
  }

  return null;
};

const ensureInningsInitialized = (match) => {
  if (Array.isArray(match.innings) && match.innings.length > 0) {
    return;
  }

  match.innings = buildInitialInnings({
    format: match.format,
    teamAName: match.teamA.name,
    teamBName: match.teamB.name,
  });

  const active = getCurrentInningsDoc(match);

  if (active) {
    active.runs = match.runs ?? 0;
    active.wickets = match.wickets ?? 0;
    active.legalBalls = match.legalBalls ?? 0;
    active.target = match.target ?? null;
    active.status = match.status;
  }
};

export const finalizeLimitedOversResult = (match, secondInnings) => {
  const firstInnings = match.innings.find((item) => item.inningsNumber === 1);

  if (!firstInnings) {
    match.status = "completed";
    return;
  }

  if (secondInnings.target !== null && secondInnings.runs >= secondInnings.target) {
    const wicketsRemaining = Math.max(0, 10 - secondInnings.wickets);
    match.winner = secondInnings.battingTeam;
    match.result = `${secondInnings.battingTeam} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? "" : "s"}`;
  } else if (secondInnings.runs === firstInnings.runs) {
    match.winner = null;
    match.result = "Match tied";
  } else {
    const runMargin = firstInnings.runs - secondInnings.runs;
    match.winner = firstInnings.battingTeam;
    match.result = `${firstInnings.battingTeam} won by ${runMargin} run${runMargin === 1 ? "" : "s"}`;
  }

  match.status = "completed";
};

const finalizeTestResult = (match, activeInnings) => {
  const inn1 = match.innings.find((item) => item.inningsNumber === 1);
  const inn2 = match.innings.find((item) => item.inningsNumber === 2);
  const inn3 = match.innings.find((item) => item.inningsNumber === 3);
  const inn4 = match.innings.find((item) => item.inningsNumber === 4);

  const teamATotal = (inn1?.runs ?? 0) + (inn3?.runs ?? 0);

  if (activeInnings.inningsNumber === 3 && inn2 && teamATotal < inn2.runs) {
    const margin = inn2.runs - teamATotal;
    match.winner = inn2.battingTeam;
    match.result = `${inn2.battingTeam} won by an innings and ${margin} run${margin === 1 ? "" : "s"}`;
    match.status = "completed";
    return true;
  }

  if (activeInnings.inningsNumber === 4 && inn4) {
    const teamBTotal = (inn2?.runs ?? 0) + inn4.runs;

    if (inn4.target !== null && inn4.runs >= inn4.target) {
      const wicketsRemaining = Math.max(0, 10 - inn4.wickets);
      match.winner = inn4.battingTeam;
      match.result = `${inn4.battingTeam} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? "" : "s"}`;
    } else if (teamBTotal === teamATotal) {
      match.winner = null;
      match.result = "Match tied";
    } else {
      const margin = teamATotal - teamBTotal;
      match.winner = inn1.battingTeam;
      match.result = `${inn1.battingTeam} won by ${margin} run${margin === 1 ? "" : "s"}`;
    }

    match.status = "completed";
    return true;
  }

  return false;
};

// Process and store one delivery safely inside a MongoDB transaction.
export const processBall = async (matchId, delivery) => {
  if (!delivery || typeof delivery !== "object") {
    throw new Error("Invalid delivery data");
  }

  const {
    batter,
    bowler,
    runs = 0,
    extras = 0,
    extraType = null,
    isWicket = false,
    wicketType = null,
  } = delivery;

  // Validate delivery data.
  const validExtraTypes = ["wide", "no-ball", "bye", "leg-bye", null];

  if (!batter || typeof batter !== "string" || !batter.trim()) {
    throw new Error("Valid batter name is required");
  }

  if (!bowler || typeof bowler !== "string" || !bowler.trim()) {
    throw new Error("Valid bowler name is required");
  }

  if (!Number.isInteger(runs) || runs < 0) {
    throw new Error("Runs must be a non-negative integer");
  }

  if (!Number.isInteger(extras) || extras < 0) {
    throw new Error("Extras must be a non-negative integer");
  }

  if (!validExtraTypes.includes(extraType)) {
    throw new Error("Invalid extra type");
  }

  if (typeof isWicket !== "boolean") {
    throw new Error("isWicket must be a boolean");
  }

  if (isWicket && !wicketType) {
    throw new Error("Wicket type is required for a wicket");
  }

  if (extraType === null && extras !== 0) {
    throw new Error("Normal deliveries cannot have extras");
  }

  if (extraType !== null && extras < 1) {
    throw new Error("Extra deliveries must have at least 1 extra run");
  }

  if (["wide", "bye", "leg-bye"].includes(extraType) && runs !== 0) {
    throw new Error("Batter runs must be zero for this extra type");
  }

  // Wides and no-balls are illegal deliveries.
  const isLegal = !["wide", "no-ball"].includes(extraType);
  const totalRuns = runs + extras;

  const session = await mongoose.startSession();
  let result;

  try {
    await session.withTransaction(async () => {
      // Read the latest match state inside the transaction.
      const match = await Match.findOne({ matchId }).session(session);

      if (!match) {
        throw new Error("Match not found");
      }

      if (match.status !== "live") {
        throw new Error("Match is not live");
      }

      ensureInningsInitialized(match);

      const { maxInnings } = getFormatConfig(match.format);
      const maxOvers = getEffectiveMaxOvers(match);
      const activeInnings = getCurrentInningsDoc(match);

      if (!activeInnings || activeInnings.status !== "live") {
        throw new Error("Innings is already complete");
      }

      if (
        activeInnings.wickets >= 10 ||
        (maxOvers !== null && activeInnings.legalBalls >= maxOvers * 6) ||
        (activeInnings.target !== null &&
          activeInnings.runs >= activeInnings.target)
      ) {
        throw new Error("Innings is already complete");
      }

      const innings = delivery.innings ?? match.currentInnings;

      if (
        !Number.isInteger(innings) ||
        innings < 1 ||
        innings !== match.currentInnings
      ) {
        throw new Error("Invalid innings number");
      }

      // Allocate a globally unique sequence number for this match.
      const nextSeq = match.lastSeq + 1;

      // Calculate the over and ball position independently for this innings.
      const over = Math.floor(activeInnings.legalBalls / 6);
      const ball = (activeInnings.legalBalls % 6) + 1;

      // Save the delivery inside the transaction.
      const savedBalls = await Ball.create(
        [
          {
            matchId,
            cycleId: match.cycleId ?? 1,
            innings,
            seq: nextSeq,
            over,
            ball,
            batter: batter.trim(),
            bowler: bowler.trim(),
            runs,
            extras,
            extraType,
            totalRuns,
            isWicket,
            wicketType,
          },
        ],
        { session },
      );

      // Persist the durable commentary outbox job atomically with the ball.
      const savedBall = savedBalls[0];
      await CommentaryJob.create(
        [
          {
            matchId,
            cycleId: savedBall.cycleId ?? 1,
            seq: nextSeq,
            delivery: {
              innings,
              over,
              ball,
              batter: savedBall.batter,
              bowler: savedBall.bowler,
              runs,
              extras,
              extraType,
              totalRuns,
              isWicket,
              wicketType,
            },
          },
        ],
        { session },
      );

      // Update the active innings scorecard and global sequence counter.
      match.lastSeq = nextSeq;
      activeInnings.runs += totalRuns;

      if (isWicket) {
        activeInnings.wickets += 1;
      }

      if (isLegal) {
        activeInnings.legalBalls += 1;
      }

      // Check whether the current innings has just ended.
      const completionReason = determineCompletionReason(
        activeInnings,
        maxOvers,
      );

      // Capture the scoreboard for the innings that received this delivery
      // before any transition resets top-level mirror fields for the next innings.
      const completedInningsSnapshot = buildInningsSummary({
        inningsNumber: activeInnings.inningsNumber,
        battingTeam: activeInnings.battingTeam,
        bowlingTeam: activeInnings.bowlingTeam,
        runs: activeInnings.runs,
        wickets: activeInnings.wickets,
        legalBalls: activeInnings.legalBalls,
        target: activeInnings.target,
        status: completionReason ? "completed" : activeInnings.status,
        completionReason,
      });

      let inningsCompleted = false;
      let matchCompleted = false;
      let inningsTransition = null;

      if (completionReason) {
        inningsCompleted = true;
        activeInnings.status = "completed";
        activeInnings.completionReason = completionReason;

        if (match.format === "TEST") {
          matchCompleted = finalizeTestResult(match, activeInnings);

          if (!matchCompleted && activeInnings.inningsNumber < maxInnings) {
            const nextNumber = activeInnings.inningsNumber + 1;
            const nextInnings = match.innings.find(
              (item) => item.inningsNumber === nextNumber,
            );

            if (nextInnings) {
              if (nextNumber === 4) {
                const inn1 = match.innings.find((i) => i.inningsNumber === 1);
                const inn2 = match.innings.find((i) => i.inningsNumber === 2);
                const inn3 = match.innings.find((i) => i.inningsNumber === 3);
                const lead =
                  (inn1?.runs ?? 0) + (inn3?.runs ?? 0) - (inn2?.runs ?? 0);
                nextInnings.target = Math.max(1, lead + 1);
                match.target = nextInnings.target;
              }

              nextInnings.status = "live";
              match.currentInnings = nextNumber;

              inningsTransition = {
                type: "innings_transition",
                matchId,
                seq: nextSeq,
                fromInnings: activeInnings.inningsNumber,
                toInnings: nextNumber,
                target: nextInnings.target ?? null,
                completionReason,
                previousInnings: completedInningsSnapshot,
                currentInnings: buildInningsSummary(nextInnings),
              };
            }
          }
        } else if (activeInnings.inningsNumber < maxInnings) {
          // Limited-overs (T20/ODI): transition from innings 1 to innings 2.
          const target = activeInnings.runs + 1;
          const nextNumber = activeInnings.inningsNumber + 1;
          const nextInnings = match.innings.find(
            (item) => item.inningsNumber === nextNumber,
          );

          nextInnings.status = "live";
          nextInnings.target = target;
          nextInnings.runs = 0;
          nextInnings.wickets = 0;
          nextInnings.legalBalls = 0;
          nextInnings.completionReason = null;

          match.currentInnings = nextNumber;
          match.target = target;
          match.status = "live";

          inningsTransition = {
            type: "innings_transition",
            matchId,
            seq: nextSeq,
            fromInnings: activeInnings.inningsNumber,
            toInnings: nextNumber,
            target,
            completionReason,
            previousInnings: completedInningsSnapshot,
            currentInnings: buildInningsSummary(nextInnings),
          };
        } else {
          finalizeLimitedOversResult(match, activeInnings);
          matchCompleted = true;
        }
      }

      // Mirror the now-current innings onto top-level legacy fields.
      const currentAfterUpdate = getCurrentInningsDoc(match) || activeInnings;
      match.runs = currentAfterUpdate.runs;
      match.wickets = currentAfterUpdate.wickets;
      match.legalBalls = currentAfterUpdate.legalBalls;

      match.markModified("innings");
      await match.save({ session });

      result = {
        ball: savedBalls[0],
        scoreboard: {
          innings: completedInningsSnapshot.inningsNumber,
          battingTeam: completedInningsSnapshot.battingTeam,
          bowlingTeam: completedInningsSnapshot.bowlingTeam,
          runs: completedInningsSnapshot.runs,
          wickets: completedInningsSnapshot.wickets,
          legalBalls: completedInningsSnapshot.legalBalls,
          overs: completedInningsSnapshot.overs,
          target: completedInningsSnapshot.target,
          status: completedInningsSnapshot.status,
          completionReason: completedInningsSnapshot.completionReason,
        },
        matchState: {
          matchId: match.matchId,
          cycleId: match.cycleId ?? 1,
          format: match.format,
          maxOvers,
          status: match.status,
          currentInnings: match.currentInnings,
          target: match.target ?? null,
          winner: match.winner ?? null,
          result: match.result ?? null,
          lastSeq: match.lastSeq,
          innings: match.innings.map(buildInningsSummary),
        },
        inningsCompleted,
        matchCompleted,
        inningsTransition,
      };
    });

    return result;
  } finally {
    await session.endSession();
  }
};
