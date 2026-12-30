import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import Prediction from "../models/Prediction.js";
import MatchCycle from "../models/MatchCycle.js";
import User from "../models/User.js";
import mongoose from "mongoose";
import {
  getEffectiveMaxOvers,
  resolveActiveInningsSnapshot,
} from "./matchHelpers.js";

export const submitPrediction = async ({
  matchId,
  userId,
  innings,
  over,
  bucket,
}) => {
  const validBuckets = ["0-5", "6-10", "11+"];

  if (!validBuckets.includes(bucket)) {
    throw new Error("Invalid prediction bucket");
  }

  if (!Number.isInteger(innings) || innings < 1) {
    throw new Error("Invalid innings number");
  }

  if (!Number.isInteger(over) || over < 0) {
    throw new Error("Invalid over number");
  }

  const session = await mongoose.startSession();

  let prediction;

  try {
    await session.withTransaction(async () => {
      const match = await Match.findOne({ matchId }).session(session);

      if (!match) {
        throw new Error("Match not found");
      }

      if (match.status !== "live") {
        throw new Error("Predictions are only allowed for live matches");
      }

      if (innings !== match.currentInnings) {
        throw new Error("Invalid innings for this match");
      }

      const activeInnings = resolveActiveInningsSnapshot(match);

      if (activeInnings.status !== "live" || activeInnings.wickets >= 10) {
        throw new Error("Innings is already complete");
      }

      const maxOvers = getEffectiveMaxOvers(match);

      if (
        maxOvers !== null &&
        activeInnings.legalBalls >= maxOvers * 6
      ) {
        throw new Error("Innings is already complete");
      }

      const nextUnstartedOver =
        Math.floor(activeInnings.legalBalls / 6) +
        (activeInnings.legalBalls % 6 === 0 ? 0 : 1);

      if (maxOvers !== null && nextUnstartedOver >= maxOvers) {
        throw new Error("No more overs remaining to predict in this innings");
      }

      if (over !== nextUnstartedOver) {
        throw new Error("You can only predict the next unstarted over");
      }

      const overStarted = await Ball.exists({
        matchId,
        ...(match.cycleId === undefined || match.cycleId === 1
          ? { $or: [{ cycleId: 1 }, { cycleId: { $exists: false } }] }
          : { cycleId: match.cycleId }),
        innings,
        over,
      }).session(session);

      if (overStarted) {
        throw new Error("Predictions for this over are locked");
      }

      // Coordinate with ball processing through the Match document.
      match.predictionVersion += 1;
      await match.save({ session });

      const predictions = await Prediction.create(
        [
          {
            matchId,
            cycleId: match.cycleId ?? 1,
            userId,
            innings,
            over,
            bucket,
          },
        ],
        { session }
      );

      prediction = predictions[0];
    });

    return prediction;
  } finally {
    await session.endSession();
  }
};


// Determine the prediction bucket from actual over runs.
export const getRunsBucket = (runs) => {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
};

// Calculate points for a prediction.
export const calculatePoints = (predictedBucket, actualBucket) => {
  if (predictedBucket === actualBucket) {
    return 10;
  }

  const buckets = ["0-5", "6-10", "11+"];

  const predictedIndex = buckets.indexOf(predictedBucket);
  const actualIndex = buckets.indexOf(actualBucket);

  return Math.abs(predictedIndex - actualIndex) === 1 ? 3 : 0;
};

export const recoverPendingPredictionSettlements = async (matchId) => {
  const pending = await Prediction.find({ matchId, isEvaluated: false }).select("cycleId innings over").lean();
  const contexts = new Map();
  for (const prediction of pending) {
    const key = `${prediction.cycleId ?? 1}:${prediction.innings}:${prediction.over}`;
    contexts.set(key, { cycleId: prediction.cycleId ?? 1, innings: prediction.innings, over: prediction.over });
  }
  const results = [];
  for (const context of contexts.values()) {
    results.push(await evaluateCompletedOver({ matchId, ...context, allowPartial: true }));
  }
  return results;
};

export const recoverAllPendingPredictionSettlements = async () => {
  const matchIds = await Prediction.distinct("matchId", { isEvaluated: false });
  const results = [];
  for (const matchId of matchIds) results.push(...await recoverPendingPredictionSettlements(matchId));
  return results;
};

// Evaluate predictions after an over is completed.
export const evaluateCompletedOver = async ({
  matchId,
  cycleId,
  innings,
  over,
  allowPartial = false,
}) => {
  const activeMatch = cycleId === undefined
    ? await Match.findOne({ matchId }).select("cycleId").lean()
    : null;
  const evaluatedCycle = cycleId ?? activeMatch?.cycleId ?? 1;
  const cycleFilter = evaluatedCycle === 1
    ? { $or: [{ cycleId: 1 }, { cycleId: { $exists: false } }] }
    : { cycleId: evaluatedCycle };

  // 1. Fetch all deliveries belonging to this over.
  const balls = await Ball.find({
    matchId,
    ...cycleFilter,
    innings,
    over,
  }).lean();

  // 2. Count legal deliveries.
  const legalDeliveries = balls.filter(
    (ball) => !["wide", "no-ball"].includes(ball.extraType)
  ).length;

  let inningsComplete = false;
  if (allowPartial && legalDeliveries < 6) {
    const activeCycleMatch = await Match.findOne({ matchId, cycleId: evaluatedCycle }).select("innings").lean();
    const historicalCycle = activeCycleMatch ? null : await MatchCycle.findOne({ matchId, cycleId: evaluatedCycle }).select("innings").lean();
    const inningsState = (activeCycleMatch ?? historicalCycle)?.innings?.find((entry) => entry.inningsNumber === innings);
    inningsComplete = inningsState?.status === "completed";
  }

  // An over is complete after six legal deliveries. A final partial over is
  // settled when the innings ends; its score is all runs in that partial over.
  if (legalDeliveries < 6 && !inningsComplete) {
    return {
      evaluated: false,
      message: "Over is not completed yet",
    };
  }

  // 3. Calculate total runs, including extras.
  const actualRuns = balls.reduce(
    (total, ball) => total + ball.totalRuns,
    0
  );

  const actualBucket = getRunsBucket(actualRuns);

  // 4. Find predictions that haven't been evaluated.
  const predictions = await Prediction.find({
    matchId,
    ...cycleFilter,
    innings,
    over,
    isEvaluated: false,
  }).lean();

  // Conditional updates make evaluation safe to retry after a crash.
  const operations = predictions.map((prediction) => ({
    updateOne: {
      filter: {
        _id: prediction._id,
        ...cycleFilter,
        isEvaluated: false,
      },
      update: {
        $set: {
          points: calculatePoints(
            prediction.bucket,
            actualBucket
          ),
          isEvaluated: true,
        },
      },
    },
  }));

  if (operations.length > 0) {
    await Prediction.bulkWrite(operations);
  }

  return {
    evaluated: true,
    matchId,
    innings,
    over,
    actualRuns,
    actualBucket,
    predictionsEvaluated: predictions.length,
  };
};


export const getLeaderboard = async (matchId) => {
  // 1. Check whether the match exists.
  const match = await Match.findOne({ matchId }).lean();

  if (!match) {
    throw new Error("Match not found");
  }

  // 2. Group evaluated predictions by user.
  const leaderboard = await Prediction.aggregate([
    {
      $match: {
        matchId,
        cycleId: match.cycleId ?? 1,
        isEvaluated: true,
      },
    },
    {
      $group: {
        _id: "$userId",
        totalPoints: { $sum: "$points" },
        predictionsCount: { $sum: 1 },
        exactPredictions: { $sum: { $cond: [{ $eq: ["$points", 10] }, 1, 0] } },
        adjacentPredictions: { $sum: { $cond: [{ $eq: ["$points", 3] }, 1, 0] } },
      },
    },
    {
      $lookup: {
        from: User.collection.name,
        localField: "_id",
        foreignField: "_id",
        as: "user",
      },
    },
    {
      $unwind: "$user",
    },
    {
      $project: {
        _id: 0,
        userId: "$_id",
        name: "$user.name",
        totalPoints: 1,
        predictionsCount: 1,
        exactPredictions: 1,
        adjacentPredictions: 1,
      },
    },
    {
      $sort: {
        totalPoints: -1,
        name: 1,
      },
    },
  ]);

  // 3. Add ranking positions.
  return leaderboard.map((entry, index) => ({
    rank: index + 1,
    ...entry,
  }));
};
