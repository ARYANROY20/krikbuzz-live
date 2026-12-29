import test from "node:test";
import assert from "node:assert/strict";
import {
  buildApiUrl,
  askMatchQuestion,
  authenticateChatUser,
  createChatWebSocketUrl,
  createMatchWebSocketUrl,
  fetchBallHistory,
  getApiBaseUrl,
  getApiConfigurationError,
  fetchCommentaryHistory,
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

test("commentary history requests the selected cycle and Ask posts only the question", async () => {
  let historyCall;
  const history = await fetchCommentaryHistory("demo room", 5, {
    fetchImpl: async (...args) => { historyCall = args; return ok({ cycleId: 5, commentary: [] }); },
  });
  assert.equal(historyCall[0], "http://localhost:5000/api/matches/demo%20room/commentary?cycleId=5");
  assert.equal(history.cycleId, 5);

  let askCall;
  await askMatchQuestion("demo", "Who scored most?", {
    fetchImpl: async (...args) => { askCall = args; return ok({ answer: "A Batter." }); },
  });
  assert.equal(askCall[0], "http://localhost:5000/api/matches/demo/ask");
  assert.equal(askCall[1].method, "POST");
  assert.deepEqual(JSON.parse(askCall[1].body), { question: "Who scored most?" });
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
  const url = new URL(createChatWebSocketUrl("demo", 5, 42));
  assert.equal(url.protocol, "ws:");
  assert.equal(url.pathname, "/ws");
  assert.equal(url.searchParams.get("matchId"), "demo");
  assert.equal(url.searchParams.get("cycleId"), "5");
  assert.equal(url.searchParams.get("since"), "42");
  const liveUrl = new URL(createMatchWebSocketUrl("demo"));
  assert.equal(liveUrl.searchParams.get("matchId"), "demo");
  assert.equal(liveUrl.searchParams.has("cycleId"), false);
  const resumedUrl = new URL(createMatchWebSocketUrl("demo", undefined, 42));
  assert.equal(resumedUrl.searchParams.get("since"), "42");
});

test("web ball history can request only the active cycle while default since remains global", async () => {
  const calls = [];
  const fetchImpl = async (...args) => { calls.push(args[0]); return ok({ balls: [] }); };
  await fetchBallHistory("demo", 0, { cycleId: 5, fetchImpl });
  await fetchBallHistory("demo", 12, { fetchImpl });
  assert.equal(calls[0], "http://localhost:5000/api/matches/demo/balls?since=0&cycleId=5");
  assert.equal(calls[1], "http://localhost:5000/api/matches/demo/balls?since=12");
});

test("rejected API response preserves the safe status and message", async () => {
  await assert.rejects(
    () => postChatMessage("demo", "unsafe", "token", {
      fetchImpl: async () => ({ ok: false, status: 422, json: async () => ({ message: "Message was rejected by moderation" }) }),
    }),
    (error) => error.status === 422 && /moderation/.test(error.message),
  );
});

test("production API configuration rejects missing URLs while development keeps localhost", () => {
  assert.throws(() => getApiBaseUrl({ PROD: true }), /VITE_API_BASE_URL/);
  assert.match(getApiConfigurationError({ PROD: true }), /Vercel project and redeploy/);
  assert.equal(getApiBaseUrl({ PROD: false }), "http://localhost:5000");
  assert.equal(getApiBaseUrl({ PROD: true, VITE_API_BASE_URL: "https://api.example/" }), "https://api.example");
  assert.equal(buildApiUrl("/api/matches", { PROD: true, VITE_API_BASE_URL: "https://api.example/" }), "https://api.example/api/matches");
});

test("configured HTTPS and HTTP API base URLs produce secure matching WebSocket schemes", () => {
  assert.equal(new URL(createMatchWebSocketUrl("demo", undefined, undefined, "https://api.example")).protocol, "wss:");
  assert.equal(new URL(createMatchWebSocketUrl("demo", undefined, undefined, "http://localhost:5000")).protocol, "ws:");
});
