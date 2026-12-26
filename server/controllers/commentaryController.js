import Commentary from "../models/Commentary.js";
import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";

const HISTORY_LIMIT = 100;

export const getCommentaryHistory = async (req, res) => {
  const { id: matchId } = req.params;
  const requestedCycle = req.query.cycleId;

  if (
    requestedCycle !== undefined &&
    (typeof requestedCycle !== "string" || !/^\d+$/.test(requestedCycle))
  ) {
    return res.status(400).json({ message: "cycleId must be a positive integer" });
  }

  const parsedCycle = requestedCycle === undefined ? undefined : Number(requestedCycle);
  if (parsedCycle !== undefined && (!Number.isSafeInteger(parsedCycle) || parsedCycle < 1)) {
    return res.status(400).json({ message: "cycleId must be a positive integer" });
  }

  try {
    const match = await Match.findOne({ matchId });
    if (!match) return res.status(404).json({ message: "Match not found" });

    const activeCycleId = Number.isSafeInteger(match.cycleId) && match.cycleId > 0
      ? match.cycleId
      : 1;
    const cycleId = parsedCycle ?? activeCycleId;
    if (cycleId !== activeCycleId) {
      const completedCycle = await MatchCycle.exists({ matchId, cycleId });
      if (!completedCycle) return res.status(404).json({ message: "Match cycle not found" });
    }

    const newestFirst = await Commentary.find({ matchId, cycleId })
      .sort({ seq: -1, _id: -1 })
      .limit(HISTORY_LIMIT)
      .lean();
    const commentary = newestFirst.reverse();
    return res.status(200).json({
      matchId,
      cycleId,
      lastSeq: Number.isSafeInteger(match.lastSeq) ? match.lastSeq : 0,
      count: commentary.length,
      commentary,
    });
  } catch (error) {
    console.error("Get commentary history error:", error?.name ?? "Error");
    return res.status(500).json({ message: "Server error while fetching commentary" });
  }
};
