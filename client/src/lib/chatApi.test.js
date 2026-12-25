import test from "node:test";
import assert from "node:assert/strict";
import {
  authenticateChatUser,
  createChatWebSocketUrl,
  fetchChatHistory,
  postChatMessage,
} from "./chatApi.js";

const ok = (payload) => ({ ok: true, json: async () => payload });

test("chat history request targets the selected cycle", async () => {
  let call;
  const result = await fetchChatHistory("demo room", 4, {
    fetchImpl: async (...args) => { call = args; return ok({ cycleId: 4, messages: [] }); },
  });
  assert.equal(call[0], "http://localhost:5000/api/matches/demo%20room/chat?cycleId=4");
  assert.equal(result.cycleId, 4);
});

test("chat submission includes the bearer token and only the message text", async () => {
  let call;
  await postChatMessage("demo", "hello", "test-token", {
    fetchImpl: async (...args) => { call = args; return ok({ chat: { id: "1" } }); },
  });
  assert.equal(call[0], "http://localhost:5000/api/matches/demo/chat");
  assert.equal(call[1].headers.Authorization, "Bearer test-token");
  assert.deepEqual(JSON.parse(call[1].body), { text: "hello" });
});

test("existing authentication API and WebSocket cycle URL are reused", async () => {
  let call;
  await authenticateChatUser("signup", { name: "Fan", email: "fan@example.test", password: "password" }, {
    fetchImpl: async (...args) => { call = args; return ok({ token: "jwt", user: { name: "Fan" } }); },
  });
  assert.equal(call[0], "http://localhost:5000/api/auth/signup");
  const url = new URL(createChatWebSocketUrl("demo", 5));
  assert.equal(url.protocol, "ws:");
  assert.equal(url.pathname, "/ws");
  assert.equal(url.searchParams.get("matchId"), "demo");
  assert.equal(url.searchParams.get("cycleId"), "5");
});

test("rejected API response preserves the safe status and message", async () => {
  await assert.rejects(
    () => postChatMessage("demo", "unsafe", "token", {
      fetchImpl: async () => ({ ok: false, status: 422, json: async () => ({ message: "Message was rejected by moderation" }) }),
    }),
    (error) => error.status === 422 && /moderation/.test(error.message),
  );
});
