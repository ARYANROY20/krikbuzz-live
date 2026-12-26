import Match from "../models/Match.js";
import {
  isMatchSimulatorRunning,
  startMatchSimulator,
} from "../services/matchSimulator.js";

const validMatchId = (matchId) =>
  typeof matchId === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(matchId);

export const createStartSimulatorController = ({
  MatchModel = Match,
  isRunning = isMatchSimulatorRunning,
  start = startMatchSimulator,
} = {}) => async (req, res) => {
  const { id } = req.params ?? {};
  if (!validMatchId(id)) {
    return res.status(400).json({ message: "A valid match ID is required." });
  }

  const body = req.body ?? {};
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).some((key) => key !== "action")
    || (body.action !== undefined && body.action !== "start")) {
    return res.status(400).json({ message: "Invalid simulator request." });
  }

  try {
    const match = await MatchModel.findOne({ matchId: id }).select("status");
    if (!match) return res.status(404).json({ message: "Match not found." });
    if (match.status !== "live" && match.status !== "completed") {
      return res.status(409).json({ message: "Simulator requires a live or completed match." });
    }
    if (isRunning(id)) {
      return res.status(409).json({ message: "Simulator is already running for this match." });
    }

    start(id);
    return res.status(202).json({
      message: "Simulator started.",
      matchId: id,
      status: "starting",
    });
  } catch {
    return res.status(500).json({ message: "Unable to start simulator." });
  }
};

export const startSimulator = createStartSimulatorController();
