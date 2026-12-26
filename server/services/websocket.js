import { WebSocketServer, WebSocket } from "ws";
import { URL } from "node:url";

import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";
import Ball from "../models/Ball.js";

const subscribers = new Map();

const sendMessage = (socket, message) => {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
};

export const initializeWebSocket = (server) => {
  const wss = new WebSocketServer({
    server,
    path: "/ws",
  });

  wss.on("connection", async (socket, request) => {
    let matchId;
    let subscriber;

    try {
      const url = new URL(request.url, "http://localhost");

      matchId = url.searchParams.get("matchId");
      const since = url.searchParams.get("since") ?? "0";
      const requestedCycle = url.searchParams.get("cycleId");

      if (!matchId) {
        sendMessage(socket, {
          type: "error",
          message: "matchId is required",
        });
        socket.close(1008, "matchId is required");
        return;
      }

      if (!/^\d+$/.test(since) || !Number.isSafeInteger(Number(since))) {
        sendMessage(socket, {
          type: "error",
          message: "Invalid sequence number",
        });
        socket.close(1008, "Invalid sequence number");
        return;
      }

      const sinceSeq = Number(since);

      // Verify that the requested match exists.
      const match = await Match.findOne({ matchId }).lean();

      if (!match) {
        sendMessage(socket, {
          type: "error",
          message: "Match not found",
        });
        socket.close(1008, "Match not found");
        return;
      }

      let cycleId = match.cycleId ?? 1;
      if (requestedCycle !== null) {
        if (!/^\d+$/.test(requestedCycle) || !Number.isSafeInteger(Number(requestedCycle)) || Number(requestedCycle) < 1) {
          sendMessage(socket, { type: "error", message: "Invalid cycle ID" });
          socket.close(1008, "Invalid cycle ID");
          return;
        }
        cycleId = Number(requestedCycle);
        if (cycleId !== (match.cycleId ?? 1)) {
          const cycleExists = await MatchCycle.exists({ matchId, cycleId });
          if (!cycleExists) {
            sendMessage(socket, { type: "error", message: "Match cycle not found" });
            socket.close(1008, "Match cycle not found");
            return;
          }
        }
      }

      // Register the subscriber before replay begins.
      // This prevents new deliveries from being missed.
      subscriber = {
        socket,
        replaying: true,
        pending: [],
        pendingCommentary: [],
        cycleId,
      };

      if (!subscribers.has(matchId)) {
        subscribers.set(matchId, new Set());
      }

      subscribers.get(matchId).add(subscriber);

      // Capture the replay boundary.
      const latestMatch = await Match.findOne({ matchId }).lean();
      const highWaterSeq = latestMatch.lastSeq;

      // Fetch missed deliveries in sequence order.
      const missedBalls = await Ball.find({
        matchId,
        seq: {
          $gt: sinceSeq,
          $lte: highWaterSeq,
        },
      })
        .sort({ seq: 1 })
        .lean();

      // Send missed deliveries first.
      for (const ball of missedBalls) {
        sendMessage(socket, {
          type: "ball",
          seq: ball.seq,
          ball,
        });
      }

      // Send deliveries and lifecycle events received while replay was running.
      subscriber.pending.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));

      for (const event of subscriber.pending) {
        if (event.type === "ball") {
          if (event.seq > highWaterSeq) {
            sendMessage(socket, event);
          }
        } else if ((event.seq ?? Infinity) > highWaterSeq) {
          sendMessage(socket, event);
        }
      }

      subscriber.pending = [];
      subscriber.replaying = false;

      sendMessage(socket, {
        type: "connected",
        matchId,
        lastSeq: highWaterSeq,
        cycleId: subscriber.cycleId,
        status: latestMatch.status,
        currentInnings: latestMatch.currentInnings,
        target: latestMatch.target ?? null,
        winner: latestMatch.winner ?? null,
        result: latestMatch.result ?? null,
      });

      // Commentary has its own queue so it cannot alter ball replay ordering.
      for (const event of subscriber.pendingCommentary) sendMessage(socket, event);
      subscriber.pendingCommentary = [];

      console.log(
        `WebSocket connected: ${matchId}, since=${sinceSeq}, replayed=${missedBalls.length}`
      );

    } catch (error) {
      console.error("WebSocket connection error:", error);

      if (subscriber && matchId) {
        subscribers.get(matchId)?.delete(subscriber);
      }

      sendMessage(socket, {
        type: "error",
        message: "Unable to establish match connection",
      });

      socket.close(1011, "Server error");
    }

    socket.on("close", () => {
      if (subscriber && matchId) {
        const matchSubscribers = subscribers.get(matchId);

        matchSubscribers?.delete(subscriber);

        if (matchSubscribers?.size === 0) {
          subscribers.delete(matchId);
        }
      }
    });
  });

  console.log("WebSocket server initialized at /ws");

  return wss;
};

const dispatchEvent = (matchId, message, cycleId) => {
  const matchSubscribers = subscribers.get(matchId);

  if (!matchSubscribers) return;

  for (const subscriber of matchSubscribers) {
    if (cycleId !== undefined && subscriber.cycleId !== cycleId) continue;
    if (subscriber.replaying) {
      subscriber.pending.push(message);
    } else {
      sendMessage(subscriber.socket, message);
    }
  }
};

// Chat events are private to subscribers of the same match and match cycle.
// Ball replay and ball fanout stay match-wide with their existing global seq.
export const broadcastChat = (matchId, cycleId, message) => {
  dispatchEvent(matchId, {
    type: "chat",
    matchId,
    cycleId,
    message,
  }, cycleId);
};

// Broadcast a newly committed delivery to all fans.
export const broadcastBall = (matchId, event) => {
  dispatchEvent(matchId, {
    type: "ball",
    seq: event.seq,
    ball: event,
  });
};

// Commentary is cycle-scoped and uses a separate replay handoff queue.
export const broadcastCommentary = (matchId, event) => {
  const message = {
    type: "commentary",
    matchId,
    cycleId: event.cycleId,
    seq: event.seq,
    commentary: event.commentary,
  };
  const matchSubscribers = subscribers.get(matchId);
  if (!matchSubscribers) return;

  for (const subscriber of matchSubscribers) {
    if (subscriber.cycleId !== event.cycleId) continue;
    if (subscriber.replaying) subscriber.pendingCommentary.push(message);
    else sendMessage(subscriber.socket, message);
  }
};

// Broadcast an innings transition event (e.g. innings 1 -> innings 2).
export const broadcastInningsTransition = (matchId, transition) => {
  dispatchEvent(matchId, {
    ...transition,
    type: "innings_transition",
    matchId,
  });
};

// Broadcast match completion with the final result and innings summaries.
export const broadcastMatchComplete = (matchId, summary) => {
  dispatchEvent(matchId, {
    ...summary,
    type: "match_completed",
    matchId,
  });
};
