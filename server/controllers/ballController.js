import Ball from "../models/Ball.js";
import Match from "../models/Match.js";

// Get ball-by-ball history for a match.
export const getBalls = async (req, res) => {
  try {
    const { id } = req.params;
    const since = req.query.since ?? "0";

    // Validate sequence number.
    if (!/^\d+$/.test(since)) {
      return res.status(400).json({
        message: "since must be a non-negative integer",
      });
    }

    const sinceSeq = Number(since);

    if (!Number.isSafeInteger(sinceSeq)) {
      return res.status(400).json({
        message: "Invalid sequence number",
      });
    }

    const requestedCycle = req.query.cycleId;
    let cycleFilter = {};
    if (requestedCycle !== undefined) {
      if (typeof requestedCycle !== "string" || !/^\d+$/.test(requestedCycle) || !Number.isSafeInteger(Number(requestedCycle)) || Number(requestedCycle) < 1) {
        return res.status(400).json({ message: "cycleId must be a positive integer" });
      }
      const cycleId = Number(requestedCycle);
      cycleFilter = cycleId === 1
        ? { $or: [{ cycleId: 1 }, { cycleId: { $exists: false } }] }
        : { cycleId };
    }

    // Check whether the match exists.
    const match = await Match.findOne({ matchId: id });

    if (!match) {
      return res.status(404).json({
        message: "Match not found",
      });
    }

    // Fetch deliveries after the given sequence.
    const balls = await Ball.find({
      matchId: id,
      seq: { $gt: sinceSeq },
      ...cycleFilter,
    })
      .sort({ seq: 1 })
      .lean();

    return res.status(200).json({
      balls,
    });
  } catch (error) {
    console.error("Get balls error:", error);

    return res.status(500).json({
      message: "Server error while fetching balls",
    });
  }
};
