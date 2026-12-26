import test from "node:test";
import assert from "node:assert/strict";
import { createAskMatchController } from "../controllers/askMatchController.js";
import {
  AskMatchNotFoundError,
  AskMatchUnavailableError,
  answerMatchQuestion,
  buildAskMatchContext,
  createAskMatchAnswer,
  generateMatchAnswer,
  loadAskMatchContext,
  MAX_CONTEXT_BALLS,
} from "../services/askMatchService.js";

const response = (payload, ok = true) => ({ ok, json: async () => payload });
const output = (text) => ({ output: [{ content: [{ type: "output_text", text }] }] });
const makeRes = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const invoke = (handler, { id = "demo", body = {} } = {}) => {
  const res = makeRes();
  return handler({ params: { id }, body }, res).then(() => res);
};

test("supported question sends structured persisted context and returns provider answer", async () => {
  const context = { match: { matchId: "demo", cycleId: 2 }, innings: [{ battingFigures: [{ name: "A Batter", runs: 40 }] }] };
  let sent;
  const answer = createAskMatchAnswer({
    loadContext: async (matchId) => { assert.equal(matchId, "demo"); return context; },
    generate: async (question, suppliedContext) => { sent = { question, suppliedContext }; return "A Batter has the most runs, with 40."; },
  });
  const handler = createAskMatchController({ answer });
  const res = await invoke(handler, { body: { question: "Who scored the most runs in this innings?" } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.answer, "A Batter has the most runs, with 40.");
  assert.deepEqual(sent, { question: "Who scored the most runs in this innings?", suppliedContext: context });
});

test("insufficient data can return an explicit abstention", async () => {
  const handler = createAskMatchController({
    answer: async () => "The stored match data does not contain the requested partnership names.",
  });
  const res = await invoke(handler, { body: { question: "Who are the current partnership batters?" } });
  assert.equal(res.statusCode, 200);
  assert.match(res.body.answer, /does not contain/);
});

test("invalid, missing, malformed, and excessive questions are rejected before answering", async () => {
  let answerCalls = 0;
  const handler = createAskMatchController({ answer: async () => { answerCalls += 1; return "answer"; } });
  assert.equal((await invoke(handler)).statusCode, 400);
  assert.equal((await invoke(handler, { body: { question: "   " } })).statusCode, 400);
  assert.equal((await invoke(handler, { body: { question: { text: "question" } } })).statusCode, 400);
  assert.equal((await invoke(handler, { body: { question: "q".repeat(501) } })).statusCode, 400);
  assert.equal((await invoke(handler, { id: "\u0001", body: { question: "valid?" } })).statusCode, 400);
  assert.equal(answerCalls, 0);
});

test("missing match and unavailable provider map to safe HTTP errors", async () => {
  const missing = createAskMatchController({ answer: async () => { throw new AskMatchNotFoundError(); } });
  const unavailable = createAskMatchController({ answer: async () => { throw new AskMatchUnavailableError(); } });
  assert.equal((await invoke(missing, { body: { question: "score?" } })).statusCode, 404);
  const res = await invoke(unavailable, { body: { question: "score?" } });
  assert.equal(res.statusCode, 503);
  assert.doesNotMatch(JSON.stringify(res.body), /provider|key|secret/i);
});

test("missing API key, provider failure, timeout, empty and malformed output fail safely", async () => {
  await assert.rejects(
    () => generateMatchAnswer("score?", {}, { apiKey: "", fetchImpl: async () => assert.fail("fetch called") }),
    AskMatchUnavailableError,
  );
  await assert.rejects(
    () => generateMatchAnswer("score?", {}, { apiKey: "test-only-key", fetchImpl: async () => response({}, false) }),
    AskMatchUnavailableError,
  );
  const delayedFetch = (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () => reject(new Error("private provider detail")), { once: true });
  });
  await assert.rejects(
    () => generateMatchAnswer("score?", {}, { apiKey: "test-only-key", fetchImpl: delayedFetch, timeoutMs: 5 }),
    AskMatchUnavailableError,
  );
  for (const payload of [{}, output("  "), output("a\nb")]) {
    await assert.rejects(
      () => generateMatchAnswer("score?", {}, { apiKey: "test-only-key", fetchImpl: async () => response(payload) }),
      AskMatchUnavailableError,
    );
  }
});

test("context is bounded, selected, aggregated, and loaded with reads only", async () => {
  const match = {
    matchId: "demo", cycleId: 2, format: "T20", status: "live", currentInnings: 1,
    lastSeq: 1500, teamA: { name: "Alpha", shortName: "A" }, teamB: { name: "Beta", shortName: "B" },
    innings: [{ inningsNumber: 1, battingTeam: "Alpha", bowlingTeam: "Beta", runs: 4, wickets: 0, legalBalls: 1, status: "live" }],
  };
  let ballFilter;
  let ballLimit;
  let ballProjection;
  let cycleLimit;
  let cycleProjection;
  const balls = Array.from({ length: MAX_CONTEXT_BALLS + 1 }, (_, index) => ({
    matchId: "demo", cycleId: 2, innings: 1, seq: MAX_CONTEXT_BALLS + 1 - index, over: Math.floor(index / 6), ball: (index % 6) + 1,
    batter: index === 0 ? "A Batter" : "Earlier Batter", bowler: "B Bowler",
    runs: index === 0 ? 4 : 0, extras: 0, extraType: null,
    totalRuns: index === 0 ? 4 : 0, isWicket: false, wicketType: null,
  }));
  const query = (value, onSelect) => ({
    select(fields) { onSelect?.(fields); return this; },
    sort() { return this; },
    limit(number) { onSelect?.(number); return this; },
    lean: async () => value,
  });
  const models = {
    MatchModel: { findOne: (filter) => { assert.deepEqual(filter, { matchId: "demo" }); return query(match); } },
    MatchCycleModel: { find: (filter) => {
      assert.deepEqual(filter, { matchId: "demo" });
      return query([{ cycleId: 1, status: "completed", innings: [] }], (value) => {
        if (typeof value === "number") cycleLimit = value;
        else cycleProjection = value;
      });
    } },
    BallModel: { find: (filter) => {
      ballFilter = filter;
      return query(balls, (value) => {
        if (typeof value === "number") ballLimit = value;
        else ballProjection = value;
      });
    } },
  };
  const context = await loadAskMatchContext("demo", models);
  assert.deepEqual(ballFilter, { matchId: "demo", cycleId: 2 });
  assert.equal(ballLimit, MAX_CONTEXT_BALLS + 1);
  assert.equal(cycleLimit, 3);
  assert.match(ballProjection, /totalRuns/);
  assert.match(cycleProjection, /innings/);
  assert.equal(context.ballCoverage.truncated, true);
  assert.equal(context.ballCoverage.includedBalls, MAX_CONTEXT_BALLS);
  assert.equal(context.innings[0].battingFigures[0].runs, 4);
  assert.equal(context.innings[0].battingFigures[0].strikeRate, 400);
  assert.equal(context.innings[0].runRate, 24);
  assert.equal(context.innings[0].overFigures[0].overNumber, 1);
  assert.equal(context.innings[0].currentPartnership.completeFromAvailableData, false);
  // The model interfaces used above expose no create/update methods; loading context cannot write.
});

test("generation prompt receives the question and only compact structured context", async () => {
  let request;
  const answer = await generateMatchAnswer("Who scored most?", { innings: [], ballCoverage: { truncated: false } }, {
    apiKey: "test-only-key",
    fetchImpl: async (...args) => { request = args; return response(output("Stored figures do not show a batter total.")); },
  });
  assert.equal(answer, "Stored figures do not show a batter total.");
  const body = JSON.parse(request[1].body);
  assert.match(body.input[0].content, /Do not invent/);
  assert.match(body.input[1].content, /Who scored most\?/);
  assert.match(body.input[1].content, /\"ballCoverage\"/);
});

test("missing match is raised by the normal answer service", async () => {
  const service = createAskMatchAnswer({ loadContext: async () => null, generate: async () => assert.fail("generation called") });
  await assert.rejects(() => service("missing", "score?"), AskMatchNotFoundError);
  assert.equal(typeof answerMatchQuestion, "function");
});
