import { WebSocketServer, WebSocket } from "ws";
import { URL } from "node:url";

import Match from "../models/Match.js";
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

      // Register the subscriber before replay begins.
      // This prevents new deliveries from being missed.
      subscriber = {
        socket,
        replaying: true,
        pending: [],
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

      // Send deliveries received while replay was running.
      subscriber.pending.sort((a, b) => a.seq - b.seq);

      for (const event of subscriber.pending) {
        if (event.seq > highWaterSeq) {
          sendMessage(socket, event);
        }
      }

      subscriber.pending = [];
      subscriber.replaying = false;

      sendMessage(socket, {
        type: "connected",
        matchId,
        lastSeq: highWaterSeq,
      });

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

// Broadcast a newly committed delivery to all fans.
export const broadcastBall = (matchId, event) => {
  const matchSubscribers = subscribers.get(matchId);

  if (!matchSubscribers) return;

  const message = {
    type: "ball",
    seq: event.seq,
    ball: event,
  };

  for (const subscriber of matchSubscribers) {
    if (subscriber.replaying) {
      subscriber.pending.push(message);
    } else {
      sendMessage(subscriber.socket, message);
    }
  }
};