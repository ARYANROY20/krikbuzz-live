
import mongoose from "mongoose";
import Ball from "../models/Ball.js";
import Match from "../models/Match.js";

// Process and store one delivery safely.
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

      const innings = delivery.innings ?? match.currentInnings;

      if (
        !Number.isInteger(innings) ||
        innings < 1 ||
        innings !== match.currentInnings
      ) {
        throw new Error("Invalid innings number");
      }

      // Allocate a unique sequence number.
      const nextSeq = match.lastSeq + 1;

      // Calculate the current over and ball position.
      const over = Math.floor(match.legalBalls / 6);
      const ball = (match.legalBalls % 6) + 1;

      // Save the delivery inside the transaction.
      const savedBalls = await Ball.create(
        [
          {
            matchId,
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
        { session }
      );

      // Update the scoreboard and sequence counter.
      match.lastSeq = nextSeq;
      match.runs += totalRuns;

      if (isWicket) {
        match.wickets += 1;
      }

      if (isLegal) {
        match.legalBalls += 1;
      }

      await match.save({ session });

      result = {
        ball: savedBalls[0],
        scoreboard: {
          runs: match.runs,
          wickets: match.wickets,
          legalBalls: match.legalBalls,
          overs: `${Math.floor(match.legalBalls / 6)}.${match.legalBalls % 6}`,
        },
      };
    });

    return result;
  } finally {
    await session.endSession();
  }
};
