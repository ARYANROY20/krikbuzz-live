import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import Chat from "../models/Chat.js";
import Match from "../models/Match.js";
import User from "../models/User.js";
import { protect } from "../middleware/authMiddleware.js";
import { createPostChatMessage } from "../controllers/chatController.js";
import { createChatRateLimiter } from "../services/chatRateLimiter.js";

const originalFindOne = Match.findOne;
const originalCreate = Chat.create;
const originalFindUserById = User.findById;
const user = { _id: "user-authenticated", name: "Trusted Name" };
const response = () => ({
  statusCode: 200,
  headers: {},
  status(code) { this.statusCode = code; return this; },
  set(name, value) { this.headers[name] = value; return this; },
  json(body) { this.body = body; return this; },
});
const restore = () => { Match.findOne = originalFindOne; Chat.create = originalCreate; };
const invoke = (handler, { body = {}, authUser = user, matchId = "demo" } = {}) => {
  const res = response();
  return handler({ params: { id: matchId }, body, user: authUser }, res).then(() => res);
};

test("protect rejects an unauthenticated chat submission", async () => {
  const res = response();
  let nextCalled = false;
  await protect({ headers: {} }, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("accepted message uses authenticated identity and active cycle, ignoring spoof fields", async () => {
  let persisted;
  let broadcastArgs;
  let moderatedText;
  Match.findOne = async ({ matchId }) => matchId === "demo" ? { cycleId: 8 } : null;
  Chat.create = async (record) => {
    persisted = record;
    return { ...record, _id: "saved-id", createdAt: new Date("2026-01-01T00:00:00Z") };
  };
  const handler = createPostChatMessage({
    limiter: { consume: () => ({ allowed: true }) },
    moderate: async (text) => { moderatedText = text; return { flagged: false }; },
    broadcast: (...args) => { broadcastArgs = args; },
  });
  try {
    const res = await invoke(handler, { body: {
      text: "  Hello fans  ", userId: "spoofed-id", userName: "Spoofed Name", cycleId: 2,
    } });
    assert.equal(res.statusCode, 201);
    assert.equal(moderatedText, "Hello fans");
    assert.equal(persisted.matchId, "demo");
    assert.equal(persisted.cycleId, 8);
    assert.equal(persisted.userId, user._id);
    assert.equal(persisted.userName, user.name);
    assert.equal(persisted.text, "Hello fans");
    assert.deepEqual(broadcastArgs.slice(0, 2), ["demo", 8]);
    assert.equal(res.body.chat.id, "saved-id");
  } finally { restore(); }
});

test("invalid messages and missing matches do not call moderation", async () => {
  let moderationCalls = 0;
  let creates = 0;
  Match.findOne = async () => null;
  Chat.create = async () => { creates += 1; };
  const handler = createPostChatMessage({
    limiter: { consume: () => ({ allowed: true }) },
    moderate: async () => { moderationCalls += 1; return { flagged: false }; },
    broadcast() {},
  });
  try {
    assert.equal((await invoke(handler, { body: { text: "  " } })).statusCode, 400);
    assert.equal((await invoke(handler, { body: { text: "x".repeat(501) } })).statusCode, 400);
    assert.equal((await invoke(handler, { body: { text: "valid" } })).statusCode, 404);
    assert.equal(moderationCalls, 0);
    assert.equal(creates, 0);
  } finally { restore(); }
});

test("rate-limited and flagged messages are neither persisted nor broadcast", async () => {
  let creates = 0;
  let broadcasts = 0;
  Match.findOne = async () => ({ cycleId: 1 });
  Chat.create = async () => { creates += 1; };
  const limitedHandler = createPostChatMessage({
    limiter: { consume: () => ({ allowed: false, retryAfterMs: 1500 }) },
    moderate: async () => { assert.fail("rate-limited message reached moderation"); },
    broadcast: () => { broadcasts += 1; },
  });
  const flaggedHandler = createPostChatMessage({
    limiter: { consume: () => ({ allowed: true }) },
    moderate: async () => ({ flagged: true }),
    broadcast: () => { broadcasts += 1; },
  });
  try {
    const limited = await invoke(limitedHandler, { body: { text: "hello" } });
    assert.equal(limited.statusCode, 429);
    assert.equal(limited.headers["Retry-After"], "2");
    const flagged = await invoke(flaggedHandler, { body: { text: "unsafe" } });
    assert.equal(flagged.statusCode, 422);
    assert.equal(creates, 0);
    assert.equal(broadcasts, 0);
  } finally { restore(); }
});

test("moderation outages fail closed with 503", async () => {
  let creates = 0;
  Match.findOne = async () => ({ cycleId: 1 });
  Chat.create = async () => { creates += 1; };
  const handler = createPostChatMessage({
    limiter: { consume: () => ({ allowed: true }) },
    moderate: async () => { throw new Error("provider detail must not escape"); },
    broadcast() { assert.fail("moderation failure was broadcast"); },
  });
  try {
    const res = await invoke(handler, { body: { text: "hello" } });
    assert.equal(res.statusCode, 503);
    assert.equal(creates, 0);
    assert.match(res.body.message, /temporarily unavailable/);
  } finally { restore(); }
});

test("sliding rate limit is per user, expires old entries, and is concurrency-safe in process", async () => {
  let timestamp = 100;
  const limiter = createChatRateLimiter({ limit: 5, windowMs: 10_000, now: () => timestamp });
  const results = await Promise.all(Array.from({ length: 6 }, () => limiter.consume("same-user")));
  assert.equal(results.filter((result) => result.allowed).length, 5);
  assert.equal(results.filter((result) => !result.allowed).length, 1);
  assert.equal(limiter.consume("other-user").allowed, true);

  timestamp += 10_000;
  assert.equal(limiter.consume("same-user").allowed, true);
  assert.equal(limiter.trackedUsers, 1);
});

test("six authenticated HTTP chat posts return 201 five times then 429, with an independent user limit", async () => {
  const oldJwtSecret = process.env.JWT_SECRET;
  const testJwtSecret = "chat-rate-limit-controller-test-secret";
  process.env.JWT_SECRET = testJwtSecret;
  const users = new Map([
    ["rate-user-one", { _id: "rate-user-one", name: "First Fan" }],
    ["rate-user-two", { _id: "rate-user-two", name: "Second Fan" }],
  ]);
  User.findById = async (id) => users.get(String(id)) ?? null;
  Match.findOne = async () => ({ cycleId: 1 });

  let currentTime = 1_000;
  const limiter = createChatRateLimiter({ limit: 5, windowMs: 10_000, now: () => currentTime });
  const persisted = [];
  const broadcasted = [];
  let moderationCalls = 0;
  Chat.create = async (record) => {
    persisted.push(record);
    return { ...record, _id: `rate-chat-${persisted.length}`, createdAt: new Date() };
  };

  const capturedLogs = [];
  const originalConsoleInfo = console.info;
  console.info = (...args) => {
    capturedLogs.push(args);
  };

  const app = express();
  app.use(express.json());
  app.post(
    "/api/matches/:id/chat",
    protect,
    createPostChatMessage({
      limiter,
      moderate: async () => {
        moderationCalls += 1;
        return { flagged: false };
      },
      broadcast: (...args) => { broadcasted.push(args); },
    }),
  );
  const server = app.listen(0, "127.0.0.1");

  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    const post = (token, text, spoofUserId = "client-supplied-spoofed-id") => fetch(
      `http://127.0.0.1:${address.port}/api/matches/demo/chat`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text, userId: spoofUserId }),
      },
    );
    const tokenFor = (id) => jwt.sign({ id }, testJwtSecret);
    const firstUserToken = tokenFor("rate-user-one");
    const firstUserStatuses = [];
    let sixthResponse;

    for (let index = 0; index < 6; index += 1) {
      const response = await post(
        firstUserToken,
        `Message ${index + 1}`,
        `spoofed-user-${index + 1}`,
      );
      firstUserStatuses.push(response.status);
      if (index === 5) sixthResponse = response;
      await response.arrayBuffer();
    }

    assert.deepEqual(firstUserStatuses, [201, 201, 201, 201, 201, 429]);
    assert.equal(sixthResponse.headers.get("retry-after"), "10");

    const secondUserResponse = await post(tokenFor("rate-user-two"), "Independent user message");
    assert.equal(secondUserResponse.status, 201);
    await secondUserResponse.arrayBuffer();

    assert.equal(moderationCalls, 6);
    assert.equal(persisted.length, 6);
    assert.equal(persisted.filter((record) => record.userId === "rate-user-one").length, 5);
    assert.equal(persisted.filter((record) => record.userId === "rate-user-two").length, 1);
    assert.equal(persisted.some((record) => record.text === "Message 6"), false);
    assert.equal(persisted.some((record) => String(record.userId).startsWith("spoofed-user-")), false);
    assert.equal(broadcasted.length, 6);
    assert.equal(broadcasted.some(([, , msg]) => msg?.text === "Message 6"), false);

    // Expired window permits new HTTP messages for the first user.
    currentTime += 10_000;
    const afterExpiry = await post(firstUserToken, "After window expiry");
    assert.equal(afterExpiry.status, 201);
    await afterExpiry.arrayBuffer();
    assert.equal(persisted.length, 7);
    assert.equal(broadcasted.length, 7);

    // Diagnostic logs contain only the approved fingerprint and metadata.
    const diagLogs = capturedLogs
      .filter(([label]) => label === "Temporary chat rate-limit diagnostic")
      .map(([, payload]) => payload);
    assert.equal(diagLogs.length, 8);
    assert.deepEqual(
      diagLogs.slice(0, 6).map((entry) => ({ attempts: entry.attempts, decision: entry.decision })),
      [
        { attempts: 1, decision: "allowed" },
        { attempts: 2, decision: "allowed" },
        { attempts: 3, decision: "allowed" },
        { attempts: 4, decision: "allowed" },
        { attempts: 5, decision: "allowed" },
        { attempts: 5, decision: "rate_limited" },
      ],
    );
    assert.equal(diagLogs[6].attempts, 1);
    assert.equal(diagLogs[6].decision, "allowed");
    assert.equal(diagLogs[7].attempts, 1);
    assert.equal(diagLogs[7].decision, "allowed");

    const serialized = JSON.stringify(diagLogs);
    assert.equal(serialized.includes("rate-user-one"), false);
    assert.equal(serialized.includes("rate-user-two"), false);
    assert.equal(serialized.includes("Message "), false);
    assert.equal(serialized.includes(testJwtSecret), false);
    for (const entry of diagLogs) {
      assert.deepEqual(Object.keys(entry).sort(), ["attempts", "decision", "pid", "uptime", "userHash"]);
      assert.match(entry.userHash, /^[0-9a-f]{12}$/);
      assert.equal(entry.pid, process.pid);
      assert.equal(typeof entry.uptime, "number");
    }
  } finally {
    console.info = originalConsoleInfo;
    await new Promise((resolve) => server.close(resolve));
    Match.findOne = originalFindOne;
    Chat.create = originalCreate;
    User.findById = originalFindUserById;
    if (oldJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldJwtSecret;
  }
});

test("diagnostic logging failures do not alter HTTP status or rate-limit decisions", async () => {
  Match.findOne = async () => ({ cycleId: 1 });
  Chat.create = async (record) => ({ ...record, _id: "diag-fail-id", createdAt: new Date() });

  const innerLimiter = createChatRateLimiter({ limit: 5, windowMs: 10_000, now: () => 5_000 });
  const faultyLimiter = {
    consume: (id) => innerLimiter.consume(id),
    getAttemptCount: () => {
      throw new Error("diagnostic counter failure");
    },
  };

  const originalConsoleInfo = console.info;
  console.info = () => {
    throw new Error("console failure");
  };

  const handler = createPostChatMessage({
    limiter: faultyLimiter,
    moderate: async () => ({ flagged: false }),
    broadcast() {},
  });

  try {
    const statuses = [];
    for (let index = 0; index < 6; index += 1) {
      const res = await invoke(handler, { body: { text: `msg ${index + 1}` } });
      statuses.push(res.statusCode);
    }
    assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  } finally {
    console.info = originalConsoleInfo;
    restore();
  }
});
