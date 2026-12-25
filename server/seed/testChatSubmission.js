import test from "node:test";
import assert from "node:assert/strict";
import Chat from "../models/Chat.js";
import Match from "../models/Match.js";
import { protect } from "../middleware/authMiddleware.js";
import { createPostChatMessage } from "../controllers/chatController.js";
import { createChatRateLimiter } from "../services/chatRateLimiter.js";

const originalFindOne = Match.findOne;
const originalCreate = Chat.create;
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
