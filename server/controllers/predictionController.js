
import {
  submitPrediction,
  getLeaderboard,
} from "../services/predictionService.js";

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
