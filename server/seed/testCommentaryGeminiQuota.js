import test from "node:test";
import assert from "node:assert/strict";
import { createCommentaryGeminiQuota, CommentaryGeminiQuotaExceededError } from "../services/commentaryGeminiQuota.js";
import { generateAndSaveInningsSummary } from "../services/inningsSummaryService.js";
import { createCommentaryWorker, generateBallCommentary } from "../services/commentaryService.js";
import { generateMatchAnswer } from "../services/askMatchService.js";
import { moderateChatMessage } from "../services/moderationService.js";

const makeUsageStore = () => {
  let document = null;
  const matches = (doc, filter) => {
    if (filter.$and && !filter.$and.every((clause) => matches(doc, clause))) return false;
    if (filter.$or && !filter.$or.some((clause) => matches(doc, clause))) return false;
    for (const [key, condition] of Object.entries(filter)) {
      if (key.startsWith("$")) continue;
      const value = doc?.[key];
      if (condition && typeof condition === "object" && !(condition instanceof Date)) {
        if ("$exists" in condition && (value !== undefined) !== condition.$exists) return false;
        if ("$lte" in condition && !(value <= condition.$lte)) return false;
        if ("$lt" in condition && !(value < condition.$lt)) return false;
        if ("$ne" in condition && value === condition.$ne) return false;
      } else if (value !== condition) return false;
    }
    return true;
  };
  return {
    get document() { return document && { ...document }; },
    async findOneAndUpdate(filter, update, options = {}) {
      if (!document && options.upsert) document = { scope: filter.scope, dailyCount: 0, minuteCount: 0 };
      if (!document || !matches(document, filter)) return null;
      if (Array.isArray(update)) {
        const old = { ...document };
        const set = update[0].$set;
        const evaluate = (expr) => {
          if (Array.isArray(expr)) return expr.map(evaluate);
          if (typeof expr === "string" && expr.startsWith("$")) return old[expr.slice(1)];
          if (!expr || typeof expr !== "object" || expr instanceof Date) return expr;
          if ("$literal" in expr) return expr.$literal;
          if ("$ifNull" in expr) return evaluate(expr.$ifNull[0]) ?? evaluate(expr.$ifNull[1]);
          if ("$add" in expr) return expr.$add.map(evaluate).reduce((sum, n) => sum + n, 0);
          if ("$eq" in expr) return evaluate(expr.$eq[0]) === evaluate(expr.$eq[1]);
          if ("$cond" in expr) return evaluate(expr.$cond[0]) ? evaluate(expr.$cond[1]) : evaluate(expr.$cond[2]);
          return expr;
        };
        for (const [key, value] of Object.entries(set)) document[key] = evaluate(value);
      } else if (update.$setOnInsert && options.upsert && !document) {
        document = { ...update.$setOnInsert };
      } else if (update.$max) {
        for (const [key, value] of Object.entries(update.$max)) {
          if (!document[key] || document[key] < value) document[key] = value;
        }
      }
      return { ...document };
    },
    async updateOne(filter, update, options = {}) {
      if (!document && options.upsert) document = { ...update.$setOnInsert };
      if (!document || !matches(document, filter)) return { matchedCount: 0 };
      if (update.$max) {
        for (const [key, value] of Object.entries(update.$max)) {
          if (!document[key] || document[key] < value) document[key] = value;
        }
      }
      return { matchedCount: 1 };
    },
    findOne(filter) {
      return { lean: async () => document && matches(document, filter) ? { ...document } : null };
    },
  };
};

const makeSummaryModels = () => {
  const innings = { inningsNumber: 1, battingTeam: "Alpha", runs: 7, wickets: 1, legalBalls: 3, status: "completed" };
  const writes = [];
  const claim = { innings: [innings] };
  return {
    writes,
    MatchModel: {
      findOneAndUpdate: () => ({ lean: async () => claim }),
      updateOne: async (...args) => { writes.push(args); return { matchedCount: 1 }; },
    },
    MatchCycleModel: { findOneAndUpdate: () => ({ lean: async () => null }), updateOne: async () => ({ matchedCount: 0 }) },
    BallModel: { find: () => ({ sort() { return this; }, select() { return this; }, lean: async () => [
      { batter: "Batter A", bowler: "Bowler B", runs: 5, totalRuns: 5, isWicket: false },
      { batter: "Batter C", bowler: "Bowler B", runs: 2, totalRuns: 2, isWicket: true },
    ] }) },
  };
};

const demoBall = {
  matchId: "demo", cycleId: 2, seq: 1, innings: 1, over: 0, ball: 1,
  batter: "Batter A", bowler: "Bowler B", runs: 1, extras: 0, totalRuns: 1,
  isWicket: false, wicketType: null,
};

test("commentary and innings summaries share the cap and immediately store template fallbacks", async () => {
  const usageModel = makeUsageStore();
  let currentTime = new Date("2026-06-15T18:00:00.000Z");
  const quota = createCommentaryGeminiQuota({ usageModel, env: { COMMENTARY_MAX_RPM: "1", COMMENTARY_MAX_PER_DAY: "350" }, now: () => currentTime });
  let geminiCalls = 0;
  const mockGemini = async () => { geminiCalls += 1; return "Grounded reply."; };
  assert.equal(await generateBallCommentary(demoBall, { generateText: mockGemini, quota }), "Grounded reply.");

  const summaryModels = makeSummaryModels();
  const summary = await generateAndSaveInningsSummary("demo", 2, 1, {
    ...summaryModels,
    generateText: mockGemini,
    quota,
  });
  assert.equal(summary.generatedByAI, false);
  assert.equal(summary.highlights.length, 3);
  assert.equal(geminiCalls, 1);
  assert.equal(summaryModels.writes[0][1].$set["innings.$.summaryStatus"], "completed");

  let job = { _id: "job-1", matchId: "demo", cycleId: 2, seq: 2, delivery: demoBall, status: "pending", attempts: 0, maxAttempts: 3 };
  const savedCommentary = [];
  const worker = createCommentaryWorker({
    jobModel: {
      findOneAndUpdate: async (_filter, update) => {
        if (job.status !== "pending") return null;
        Object.assign(job, update.$set);
        job.attempts += 1;
        return { ...job };
      },
      updateOne: async (_filter, update) => { Object.assign(job, update.$set); return { matchedCount: 1 }; },
    },
    commentaryModel: {
      exists: async () => null,
      create: async (doc) => { const result = { ...doc, createdAt: currentTime }; savedCommentary.push(result); return result; },
    },
    matchModel: { findOne: () => ({ select: () => ({ lean: async () => ({ cycleId: 2 }) }) }) },
    generate: (ball) => generateBallCommentary(ball, { generateText: mockGemini, quota }),
    broadcastGenerated: () => {},
    pollIntervalMs: 0,
    now: () => currentTime,
  });
  await worker.flush();
  assert.equal(job.status, "completed");
  assert.match(savedCommentary[0].text, /delivery adds 1 run/);
  assert.equal(geminiCalls, 1);
});

test("daily usage survives quota-service recreation and resets at midnight in Los Angeles", async () => {
  const usageModel = makeUsageStore();
  let currentTime = new Date("2026-01-02T07:59:59.000Z"); // 11:59:59 PM PST on Jan 1.
  const makeQuota = () => createCommentaryGeminiQuota({
    usageModel,
    env: { COMMENTARY_MAX_RPM: "8", COMMENTARY_MAX_PER_DAY: "1" },
    now: () => currentTime,
  });
  const mockGemini = async () => "Allowed.";
  await makeQuota().generate(mockGemini, {});
  await assert.rejects(
    () => makeQuota().generate(mockGemini, {}),
    (error) => error instanceof CommentaryGeminiQuotaExceededError && error.reason === "daily_limit",
  );
  currentTime = new Date("2026-01-02T08:00:00.000Z"); // Midnight PST on Jan 2.
  assert.equal(await makeQuota().generate(mockGemini, {}), "Allowed.");
  assert.equal(usageModel.document.dayKey, "2026-01-02");
  assert.equal(usageModel.document.dailyCount, 1);
});

test("a provider 429 pauses only commentary and summaries for 60 seconds", async () => {
  const usageModel = makeUsageStore();
  let currentTime = new Date("2026-06-15T18:00:00.000Z");
  const quota = createCommentaryGeminiQuota({ usageModel, now: () => currentTime });
  let commentaryCalls = 0;
  const rateLimitedGemini = async () => {
    commentaryCalls += 1;
    const error = new Error("rate limited");
    error.status = 429;
    throw error;
  };
  await assert.rejects(() => quota.generate(rateLimitedGemini, {}), /rate limited/);
  await assert.rejects(
    () => quota.generate(async () => { commentaryCalls += 1; return "should not run"; }, {}),
    (error) => error instanceof CommentaryGeminiQuotaExceededError && error.reason === "provider_cooldown",
  );
  assert.equal(commentaryCalls, 1);

  currentTime = new Date(currentTime.getTime() + 60_000);
  assert.equal(await quota.generate(async () => { commentaryCalls += 1; return "resumed"; }, {}), "resumed");
  assert.equal(commentaryCalls, 2);
});

test("Ask the Match and chat moderation remain available when commentary quota is exhausted", async () => {
  const usageModel = makeUsageStore();
  const quota = createCommentaryGeminiQuota({ usageModel, env: { COMMENTARY_MAX_RPM: "0" } });
  await assert.rejects(() => quota.generate(async () => "unused", {}), CommentaryGeminiQuotaExceededError);

  let askCalls = 0;
  const answer = await generateMatchAnswer("How many runs?", { innings: [{ runs: 17 }] }, {
    generateText: async () => { askCalls += 1; return "17 runs."; },
  });
  let moderationCalls = 0;
  const moderation = await moderateChatMessage("Great shot!", {
    generateText: async () => { moderationCalls += 1; return "ALLOW"; },
  });
  assert.equal(answer, "17 runs.");
  assert.deepEqual(moderation, { flagged: false });
  assert.equal(askCalls, 1);
  assert.equal(moderationCalls, 1);
});
