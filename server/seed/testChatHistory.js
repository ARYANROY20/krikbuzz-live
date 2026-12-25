import test from "node:test";
import assert from "node:assert/strict";
import Chat from "../models/Chat.js";
import Match from "../models/Match.js";
import MatchCycle from "../models/MatchCycle.js";
import { getChatHistory } from "../controllers/chatController.js";

const originalMethods = {
  chatFind: Chat.find,
  matchFindOne: Match.findOne,
  matchCycleExists: MatchCycle.exists,
};

const makeResponse = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const invoke = async ({ matchId = "chat-test", query = {} } = {}) => {
  const response = makeResponse();
  await getChatHistory({ params: { id: matchId }, query }, response);
  return response;
};

const installStubs = ({ match = { matchId: "chat-test", cycleId: 3 }, completedCycles = [], records = [] } = {}) => {
  let chatFilter;
  let sortSpec;
  let limitValue;
  let cycleFilter;

  Match.findOne = async (filter) => filter.matchId === match?.matchId ? match : null;
  MatchCycle.exists = async (filter) => {
    cycleFilter = filter;
    return completedCycles.includes(filter.cycleId);
  };
  Chat.find = (filter) => {
    chatFilter = filter;
    let selected = records.filter((record) =>
      record.matchId === filter.matchId && record.cycleId === filter.cycleId
    );
    const query = {
      sort(spec) {
        sortSpec = spec;
        selected.sort((a, b) => {
          for (const [field, direction] of Object.entries(spec)) {
            const aValue = field === "_id" ? String(a[field]) : new Date(a[field]).valueOf();
            const bValue = field === "_id" ? String(b[field]) : new Date(b[field]).valueOf();
            if (aValue !== bValue) return (aValue < bValue ? -1 : 1) * direction;
          }
          return 0;
        });
        return query;
      },
      limit(value) {
        limitValue = value;
        selected = selected.slice(0, value);
        return query;
      },
      async lean() { return selected; },
    };
    return query;
  };

  return {
    get chatFilter() { return chatFilter; },
    get sortSpec() { return sortSpec; },
    get limitValue() { return limitValue; },
    get cycleFilter() { return cycleFilter; },
  };
};

const restoreMethods = () => {
  Chat.find = originalMethods.chatFind;
  Match.findOne = originalMethods.matchFindOne;
  MatchCycle.exists = originalMethods.matchCycleExists;
};

test("active-cycle history defaults to Match.cycleId", async () => {
  const stubs = installStubs({ records: [
    { _id: "active", matchId: "chat-test", cycleId: 3, text: "active" },
    { _id: "old", matchId: "chat-test", cycleId: 2, text: "old" },
  ] });
  try {
    const response = await invoke();
    assert.equal(response.statusCode, 200);
    assert.deepEqual(stubs.chatFilter, { matchId: "chat-test", cycleId: 3 });
    assert.equal(response.body.cycleId, 3);
    assert.deepEqual(response.body.messages.map((message) => message.text), ["active"]);
  } finally { restoreMethods(); }
});

test("historical-cycle history is returned only when MatchCycle exists", async () => {
  const stubs = installStubs({
    completedCycles: [2],
    records: [
      { _id: "old", matchId: "chat-test", cycleId: 2, text: "old cycle" },
      { _id: "active", matchId: "chat-test", cycleId: 3, text: "active cycle" },
    ],
  });
  try {
    const response = await invoke({ query: { cycleId: "2" } });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(stubs.cycleFilter, { matchId: "chat-test", cycleId: 2 });
    assert.deepEqual(stubs.chatFilter, { matchId: "chat-test", cycleId: 2 });
    assert.deepEqual(response.body.messages.map((message) => message.text), ["old cycle"]);
  } finally { restoreMethods(); }
});

test("invalid and nonexistent cycle IDs return 400 and 404", async () => {
  const stubs = installStubs();
  try {
    const invalid = await invoke({ query: { cycleId: "2.5" } });
    assert.equal(invalid.statusCode, 400);
    assert.equal(stubs.chatFilter, undefined);

    const missing = await invoke({ query: { cycleId: "1" } });
    assert.equal(missing.statusCode, 404);
    assert.equal(stubs.chatFilter, undefined);
  } finally { restoreMethods(); }
});

test("history never mixes messages from different cycles", async () => {
  const stubs = installStubs({
    completedCycles: [1],
    records: [
      { _id: "one", matchId: "chat-test", cycleId: 1, text: "cycle one" },
      { _id: "two", matchId: "chat-test", cycleId: 2, text: "cycle two" },
      { _id: "three", matchId: "other-match", cycleId: 1, text: "other match" },
    ],
  });
  try {
    const response = await invoke({ query: { cycleId: "1" } });
    assert.deepEqual(response.body.messages.map((message) => message.text), ["cycle one"]);
    assert.deepEqual(stubs.chatFilter, { matchId: "chat-test", cycleId: 1 });
  } finally { restoreMethods(); }
});

test("history is chronological, tie-broken by _id, and limited to latest 50", async () => {
  const records = Array.from({ length: 65 }, (_, index) => ({
    _id: `message-${String(index + 1).padStart(2, "0")}`,
    matchId: "chat-test",
    cycleId: 3,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index === 20 || index === 21 ? 20 : index)),
    text: String(index + 1),
  }));
  records.push({ _id: "outside-cycle", matchId: "chat-test", cycleId: 2, createdAt: new Date("2030-01-01"), text: "outside" });
  const stubs = installStubs({ records });
  try {
    const response = await invoke();
    assert.equal(response.statusCode, 200);
    assert.equal(stubs.limitValue, 50);
    assert.deepEqual(stubs.sortSpec, { createdAt: -1, _id: -1 });
    assert.equal(response.body.count, 50);
    assert.equal(response.body.messages[0].text, "16");
    assert.equal(response.body.messages.at(-1).text, "65");
    const tiedMessages = response.body.messages.filter(
      (message) => new Date(message.createdAt).valueOf() === Date.UTC(2026, 0, 1, 0, 0, 20),
    );
    assert.deepEqual(tiedMessages.map((message) => message._id), ["message-21", "message-22"]);
    assert.deepEqual(
      [...tiedMessages].reverse().map((message) => message._id),
      ["message-22", "message-21"],
    );
    assert.ok(response.body.messages.every((message, index, messages) =>
      index === 0 || new Date(messages[index - 1].createdAt) <= new Date(message.createdAt)
    ));
  } finally { restoreMethods(); }
});
