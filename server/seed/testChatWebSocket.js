import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import WebSocket from "ws";
import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";
import Ball from "../models/Ball.js";
import { broadcastBall, broadcastChat, broadcastCommentary, initializeWebSocket } from "../services/websocket.js";

const waitFor = async (predicate, timeoutMs = 2000) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Timed out waiting for WebSocket event");
};

test("chat delivery is match- and cycle-scoped while ball replay/fanout remain match-wide", async () => {
  const originals = { findOne: Match.findOne, exists: MatchCycle.exists, ballFind: Ball.find };
  const matchCycles = new Map([["room-a", 2], ["room-b", 1]]);
  Match.findOne = ({ matchId }) => ({
    lean: async () => matchCycles.has(matchId) ? { matchId, cycleId: matchCycles.get(matchId), lastSeq: 2 } : null,
  });
  MatchCycle.exists = async ({ matchId, cycleId }) => matchId === "room-a" && cycleId === 1;
  let ballQuery;
  Ball.find = (filter) => {
    ballQuery = filter;
    return { sort() { return this; }, lean: async () => [
      { matchId: "room-a", cycleId: 1, seq: 1 },
      { matchId: "room-a", cycleId: 2, seq: 2 },
    ] };
  };

  const server = createServer();
  const wss = initializeWebSocket(server);
  const sockets = [];
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `ws://127.0.0.1:${server.address().port}/ws`;
    const events = [[], [], []];
    const subscribe = (url, index) => {
      const socket = new WebSocket(url);
      sockets.push(socket);
      socket.on("message", (data) => { try { events[index].push(JSON.parse(data.toString())); } catch {} });
      return socket;
    };
    subscribe(`${base}?matchId=room-a&since=0&cycleId=1`, 0);
    subscribe(`${base}?matchId=room-a&since=0&cycleId=2`, 1);
    subscribe(`${base}?matchId=room-b&since=0`, 2);
    await waitFor(() => events.every((group) => group.some((entry) => entry.type === "connected")));

    const chat = {
      id: "chat-id", matchId: "room-a", cycleId: 1, userId: "user-id",
      userName: "Fan", text: "Hello", createdAt: "2026-01-01T00:00:00.000Z",
    };
    broadcastChat("room-a", 1, chat);
    await waitFor(() => events[0].some((entry) => entry.type === "chat"));
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(events[0].filter((entry) => entry.type === "chat").length, 1);
    assert.equal(events[1].some((entry) => entry.type === "chat"), false);
    assert.equal(events[2].some((entry) => entry.type === "chat"), false);
    assert.deepEqual(events[0].find((entry) => entry.type === "chat").message, chat);

    const commentaryEvent = {
      cycleId: 1,
      seq: 3,
      commentary: { text: "A grounded delivery note.", createdAt: "2026-01-01T00:00:00.000Z" },
    };
    broadcastCommentary("room-a", commentaryEvent);
    await waitFor(() => events[0].some((entry) => entry.type === "commentary"));
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(events[0].find((entry) => entry.type === "commentary"), {
      type: "commentary", matchId: "room-a", ...commentaryEvent,
    });
    assert.equal(events[1].some((entry) => entry.type === "commentary"), false);
    assert.equal(events[2].some((entry) => entry.type === "commentary"), false);

    broadcastBall("room-a", { matchId: "room-a", cycleId: 2, seq: 3, innings: 1 });
    await waitFor(() => events[0].some((entry) => entry.type === "ball" && entry.seq === 3)
      && events[1].some((entry) => entry.type === "ball" && entry.seq === 3));
    assert.equal(events[2].some((entry) => entry.type === "ball" && entry.seq === 3), false);

    const replayEvents = [];
    const replay = new WebSocket(`${base}?matchId=room-a&since=0&cycleId=1`);
    sockets.push(replay);
    replay.on("message", (data) => { try { replayEvents.push(JSON.parse(data.toString())); } catch {} });
    await waitFor(() => replayEvents.some((entry) => entry.type === "connected"));
    assert.deepEqual(replayEvents.filter((entry) => entry.type === "ball").map((entry) => entry.seq), [1, 2]);
    assert.deepEqual(ballQuery, { matchId: "room-a", seq: { $gt: 0, $lte: 2 } });

    sockets[0].close();
    await waitFor(() => sockets[0].readyState === WebSocket.CLOSED && !wss.clients.has(sockets[0]));
    broadcastChat("room-a", 1, { ...chat, id: "after-disconnect" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(events[0].some((entry) => entry.message?.id === "after-disconnect"), false);
  } finally {
    for (const socket of sockets) socket.close();
    await new Promise((resolve) => wss.close(resolve));
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    Match.findOne = originals.findOne;
    MatchCycle.exists = originals.exists;
    Ball.find = originals.ballFind;
  }
});
