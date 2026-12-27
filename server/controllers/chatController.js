import { createHash } from "node:crypto";
import Chat from "../models/Chat.js";
import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";
import { chatRateLimiter } from "../services/chatRateLimiter.js";
import {
  moderateChatMessage,
  ModerationUnavailableError,
} from "../services/moderationService.js";
import { broadcastChat } from "../services/websocket.js";

const HISTORY_LIMIT = 50;

export const getChatHistory = async (req, res) => {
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
    if (!match) {
      return res.status(404).json({ message: "Match not found" });
    }

    const activeCycleId = Number.isSafeInteger(match.cycleId) && match.cycleId > 0
      ? match.cycleId
      : 1;
    const cycleId = parsedCycle ?? activeCycleId;

    if (cycleId !== activeCycleId) {
      const completedCycle = await MatchCycle.exists({ matchId, cycleId });
      if (!completedCycle) {
        return res.status(404).json({ message: "Match cycle not found" });
      }
    }

    const newestFirst = await Chat.find({ matchId, cycleId })
      .sort({ createdAt: -1, _id: -1 })
      .limit(HISTORY_LIMIT)
      .lean();
    const messages = newestFirst.reverse();

    return res.status(200).json({
      matchId,
      cycleId,
      count: messages.length,
      messages,
    });
  } catch (error) {
    console.error("Get chat history error:", error);
    return res.status(500).json({ message: "Server error while fetching chat history" });
  }
};

export const createPostChatMessage = ({
  limiter = chatRateLimiter,
  moderate = moderateChatMessage,
  broadcast = broadcastChat,
} = {}) => async (req, res) => {
  const rawText = req.body?.text;
  if (typeof rawText !== "string") {
    return res.status(400).json({ message: "Message text must be a string" });
  }

  const text = rawText.trim();
  if (!text) {
    return res.status(400).json({ message: "Message text is required" });
  }
  if (text.length > 500) {
    return res.status(400).json({ message: "Message text must be 500 characters or fewer" });
  }

  const userId = req.user?._id;
  const userName = req.user?.name;
  if (!userId || typeof userName !== "string" || !userName.trim()) {
    return res.status(401).json({ message: "Authentication required" });
  }

  const matchId = req.params.id;
  try {
    const match = await Match.findOne({ matchId });
    if (!match) {
      return res.status(404).json({ message: "Match not found" });
    }
    const cycleId = Number.isSafeInteger(match.cycleId) && match.cycleId > 0
      ? match.cycleId
      : 1;

    const rate = limiter.consume(userId);
    // TEMPORARY: remove this diagnostic block after production verification.
    try {
      const userHash = createHash("sha256").update(String(userId)).digest("hex").slice(0, 12);
      const attempts = limiter.getAttemptCount?.(userId);
      console.info("Temporary chat rate-limit diagnostic", {
        userHash,
        attempts: Number.isInteger(attempts) ? attempts : null,
        decision: rate.allowed ? "allowed" : "rate_limited",
        pid: process.pid,
        uptime: process.uptime(),
      });
    } catch {
      // Diagnostics must never affect a rate-limit decision.
    }
    if (!rate.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
      res.set?.("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        message: "You are sending messages too quickly. Please try again shortly.",
        retryAfterSeconds,
      });
    }

    let moderation;
    try {
      moderation = await moderate(text);
    } catch (error) {
      if (error instanceof ModerationUnavailableError || error?.name === "ModerationUnavailableError") {
        return res.status(503).json({ message: "Message moderation is temporarily unavailable" });
      }
      return res.status(503).json({ message: "Message moderation is temporarily unavailable" });
    }
    if (typeof moderation?.flagged !== "boolean") {
      return res.status(503).json({ message: "Message moderation is temporarily unavailable" });
    }
    if (moderation.flagged) {
      return res.status(422).json({ message: "Message was rejected by moderation" });
    }

    const saved = await Chat.create({
      matchId,
      cycleId,
      userId,
      userName: userName.trim(),
      text,
      isModerated: true,
    });
    const message = {
      id: String(saved._id),
      matchId: saved.matchId,
      cycleId: saved.cycleId,
      userId: String(saved.userId),
      userName: saved.userName,
      text: saved.text,
      createdAt: saved.createdAt,
    };

    // Publish only after both moderation and persistence succeed.
    try {
      broadcast(matchId, cycleId, message);
    } catch (error) {
      console.error("Chat broadcast error:", error?.name ?? "Error");
    }
    return res.status(201).json({ message: "Chat message sent", chat: message });
  } catch (error) {
    console.error("Create chat message error:", error?.name ?? "Error");
    return res.status(500).json({ message: "Server error while sending chat message" });
  }
};

export const postChatMessage = createPostChatMessage();
