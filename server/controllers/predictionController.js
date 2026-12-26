
import {
  submitPrediction,
  getLeaderboard,
} from "../services/predictionService.js";
import Match from "../models/Match.js";
import Prediction from "../models/Prediction.js";

export const createMyPredictionController = ({ MatchModel = Match, PredictionModel = Prediction } = {}) => async (req, res) => {
  const { cycleId, innings, over } = req.query;
  const parsed = [cycleId, innings, over].map((value) => Number(value));
  if ([cycleId, innings, over].some((value) => value === undefined) ||
      !parsed.every(Number.isSafeInteger) || parsed[0] < 1 || parsed[1] < 1 || parsed[2] < 0) {
    return res.status(400).json({ message: "Valid cycleId, innings and over are required" });
  }
  try {
    const match = await MatchModel.findOne({ matchId: req.params.id }).lean();
    if (!match) return res.status(404).json({ message: "Match not found" });
    const activeCycle = match.cycleId ?? 1;
    if (parsed[0] !== activeCycle || parsed[1] !== match.currentInnings) {
      return res.status(409).json({ message: "Prediction context changed; refresh match state." });
    }
    const prediction = await PredictionModel.findOne({
      matchId: req.params.id,
      cycleId: activeCycle,
      userId: req.user._id,
      innings: parsed[1],
      over: parsed[2],
    }).lean();
    return res.status(200).json({ matchId: req.params.id, cycleId: activeCycle, innings: parsed[1], over: parsed[2], prediction });
  } catch {
    return res.status(500).json({ message: "Server error while fetching prediction" });
  }
};

export const getMyPrediction = createMyPredictionController();

// Submit a prediction.
export const createPrediction = async (req, res) => {
  try {
    const prediction = await submitPrediction({
      matchId: req.params.id,
      userId: req.user._id,
      innings: req.body.innings,
      over: req.body.over,
      bucket: req.body.bucket,
    });

    return res.status(201).json({
      message: "Prediction submitted successfully",
      prediction,
    });
  } catch (error) {
    console.error("Create prediction error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        message: "You have already predicted for this over",
      });
    }

    const statusCodes = {
      "Match not found": 404,
      "Invalid prediction bucket": 400,
      "Invalid innings number": 400,
      "Invalid over number": 400,
      "Predictions are only allowed for live matches": 409,
      "Innings is already complete": 409,
      "No more overs remaining to predict in this innings": 409,
      "Invalid innings for this match": 400,
      "You can only predict the next unstarted over": 409,
      "Predictions for this over are locked": 409,
    };

    return res.status(statusCodes[error.message] || 500).json({
      message: statusCodes[error.message]
        ? error.message
        : "Server error while submitting prediction",
    });
  }
};

// Get match leaderboard.
export const fetchLeaderboard = async (req, res) => {
  try {
    const leaderboard = await getLeaderboard(req.params.id);

    return res.status(200).json({
      matchId: req.params.id,
      count: leaderboard.length,
      leaderboard,
    });
  } catch (error) {
    console.error("Leaderboard error:", error);

    return res.status(error.message === "Match not found" ? 404 : 500).json({
      message:
        error.message === "Match not found"
          ? error.message
          : "Server error while fetching leaderboard",
    });
  }
};
