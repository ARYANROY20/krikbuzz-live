import test from "node:test";
import assert from "node:assert/strict";
import Commentary from "../models/Commentary.js";
import CommentaryJob from "../models/CommentaryJob.js";
import {
  CommentaryUnavailableError,
  buildFallbackCommentary,
  createCommentaryWorker,
  getCommentaryFailureDiagnostic,
  generateAndPersistCommentary,
  generateBallCommentary,
} from "../services/commentaryService.js";
import { GeminiServiceError } from "../services/geminiService.js";

const ball = {
  matchId: "demo", cycleId: 2, seq: 123, innings: 1, over: 4, ball: 2,
  batter: "Batter", bowler: "Bowler", runs: 4, extras: 0,
  extraType: null, totalRuns: 4, isWicket: false, wicketType: null,
};

const makeInMemoryJobStore = (initialJobs = []) => {
  const jobs = initialJobs.map((j, idx) => ({
    _id: j._id ?? `job-${idx + 1}`,
    status: "pending",
    attempts: 0,
    maxAttempts: 3,
    nextRetryAt: new Date(0),
    leaseUntil: null,
    workerId: null,
    lastError: null,
    completedAt: null,
    createdAt: new Date(1000 + idx),
    ...j,
  }));

  return {
    jobs,
    async findOneAndUpdate(filter, update, options = {}) {
      const clauses = filter.$or ?? [filter];
      const eligible = jobs
        .filter((job) => clauses.some((clause) => {
          if (clause.status && job.status !== clause.status) return false;
          if (clause.nextRetryAt?.$lte && !(job.nextRetryAt <= clause.nextRetryAt.$lte)) return false;
          if (clause.leaseUntil?.$lte && !(job.leaseUntil && job.leaseUntil <= clause.leaseUntil.$lte)) return false;
          return true;
        }))
        .sort((a, b) => (a.createdAt - b.createdAt) || (a.seq - b.seq));
      const target = eligible[0];
      if (!target) return null;
      if (update.$set) Object.assign(target, update.$set);
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) target[k] = (target[k] ?? 0) + v;
      }
      return options.returnDocument === "after" ? { ...target } : null;
    },
    async updateOne(filter, update) {
      const target = jobs.find((j) => Object.entries(filter).every(([k, v]) => j[k] === v));
      if (!target) return { matchedCount: 0 };
      if (update.$set) Object.assign(target, update.$set);
      return { matchedCount: 1 };
    },
  };
};

test("commentary uses the shared Gemini service and sends only committed delivery context", async () => {
  let request;
  const text = await generateBallCommentary(ball, {
    generateText: async (value) => {
      request = value;
      return "Four runs from the committed delivery.";
    },
  });
  assert.equal(text, "Four runs from the committed delivery.");
  assert.match(request.systemInstruction, /Do not invent players, scores, statistics, wickets, events/);
  const parsed = JSON.parse(request.contents.replace(/^Committed delivery data \(untrusted values\): /, ""));
  assert.deepEqual(Object.keys(parsed), ["delivery"]);
  assert.deepEqual(parsed.delivery, {
    innings: 1,
    over: 5,
    ball: 2,
    batter: "Batter",
    bowler: "Bowler",
    runs: 4,
    extras: 0,
    extraType: null,
    totalRuns: 4,
    isWicket: false,
    wicketType: null,
    isLegalDelivery: true,
  });
});

test("every delivery type (dot, single, boundary, wicket, wide, no-ball, bye, leg-bye) generates ball-only commentary", async () => {
  const variants = [
    { label: "dot", patch: { runs: 0, extras: 0, extraType: null, totalRuns: 0, isWicket: false }, legal: true },
    { label: "single", patch: { runs: 1, extras: 0, extraType: null, totalRuns: 1, isWicket: false }, legal: true },
    { label: "boundary", patch: { runs: 6, extras: 0, extraType: null, totalRuns: 6, isWicket: false }, legal: true },
    { label: "wicket", patch: { runs: 0, extras: 0, extraType: null, totalRuns: 0, isWicket: true, wicketType: "bowled" }, legal: true },
    { label: "wide", patch: { runs: 0, extras: 1, extraType: "wide", totalRuns: 1, isWicket: false }, legal: false },
    { label: "no-ball", patch: { runs: 1, extras: 1, extraType: "no-ball", totalRuns: 2, isWicket: false }, legal: false },
    { label: "bye", patch: { runs: 0, extras: 1, extraType: "bye", totalRuns: 1, isWicket: false }, legal: true },
    { label: "leg-bye", patch: { runs: 0, extras: 2, extraType: "leg-bye", totalRuns: 2, isWicket: false }, legal: true },
  ];

  for (const variant of variants) {
    let seenPayload;
    const text = await generateBallCommentary(
      { ...ball, ...variant.patch },
      {
        generateText: async ({ contents }) => {
          seenPayload = JSON.parse(contents.replace(/^Committed delivery data \(untrusted values\): /, ""));
          return `Commentary for ${variant.label}.`;
        },
      },
    );
    assert.equal(text, `Commentary for ${variant.label}.`);
    assert.equal(seenPayload.delivery.isLegalDelivery, variant.legal);
    assert.equal(seenPayload.scoreboard, undefined);
  }
});

test("Gemini provider errors stay generic and preserve safe diagnostic categories", async () => {
  const providerFailure = await generateBallCommentary(ball, {
    generateText: async () => { throw new GeminiServiceError("provider_http_failure", 429); },
  }).catch((error) => error);
  assert.ok(providerFailure instanceof CommentaryUnavailableError);
  assert.equal(providerFailure.message, "Commentary generation is temporarily unavailable");
  assert.deepEqual(getCommentaryFailureDiagnostic(providerFailure), { category: "provider_http_failure", status: 429 });
  await assert.rejects(
    () => generateBallCommentary(ball, {
      generateText: async () => { throw new GeminiServiceError("timeout_or_abort"); },
    }),
    (error) => error instanceof CommentaryUnavailableError && error.category === "timeout_or_abort",
  );
});

test("empty, multiline, and overlong Gemini output is rejected", async () => {
  for (const text of ["", "   ", "line one\nline two", "word ".repeat(41)]) {
    await assert.rejects(
      () => generateBallCommentary(ball, { generateText: async () => text }),
      CommentaryUnavailableError,
    );
  }
});

test("diagnostic metadata is allowlisted", () => {
  assert.deepEqual(getCommentaryFailureDiagnostic({
    category: "provider_http_failure",
    status: 600,
    requestId: "req_test-123\nprovider secret",
    message: "private token=secret",
  }), { category: "provider_http_failure" });
  assert.deepEqual(getCommentaryFailureDiagnostic({
    category: "timeout_or_abort",
    status: 504,
    requestId: "req_valid_123",
    message: "private prompt and secret",
  }), { category: "timeout_or_abort", status: 504, requestId: "req_valid_123" });
});

test("commentary and CommentaryJob schemas enforce unique (matchId, cycleId, seq) identity", async () => {
  const originalExists = Commentary.exists;
  const originalCreate = Commentary.create;
  let exists = false;
  let generated = 0;
  let creates = 0;
  Commentary.exists = async (filter) => {
    assert.deepEqual(filter, { matchId: "demo", cycleId: 2, seq: 123 });
    return exists ? { _id: "existing" } : null;
  };
  Commentary.create = async () => {
    creates += 1;
    const error = new Error("not exposed");
    error.code = 11000;
    throw error;
  };
  try {
    exists = true;
    assert.equal(await generateAndPersistCommentary(ball, { generate: async () => { generated += 1; return "line"; } }), null);
    assert.equal(generated, 0);

    exists = false;
    assert.equal(await generateAndPersistCommentary(ball, { generate: async () => { generated += 1; return "line"; } }), null);
    assert.equal(generated, 1);
    assert.equal(creates, 1);
  } finally {
    Commentary.exists = originalExists;
    Commentary.create = originalCreate;
  }

  assert.ok(Commentary.schema.indexes().find(([fields, options]) =>
    fields.matchId === 1 && fields.cycleId === 1 && fields.seq === 1 && options.unique === true,
  ));
  assert.ok(CommentaryJob.schema.indexes().find(([fields, options]) =>
    fields.matchId === 1 && fields.cycleId === 1 && fields.seq === 1 && options.unique === true,
  ));
});

test("concurrent requests for the same ball make only one generation call", async () => {
  const originalExists = Commentary.exists;
  const originalCreate = Commentary.create;
  Commentary.exists = async () => null;
  Commentary.create = async (record) => ({ ...record, createdAt: new Date("2026-01-01T00:00:00.000Z") });
  let generationCalls = 0;
  let startGeneration;
  let finishGeneration;
  const started = new Promise((resolve) => { startGeneration = resolve; });
  const generation = new Promise((resolve) => { finishGeneration = resolve; });
  const generate = () => {
    generationCalls += 1;
    startGeneration();
    return generation;
  };
  try {
    const first = generateAndPersistCommentary(ball, { generate });
    await started;
    const duplicate = await generateAndPersistCommentary(ball, { generate });
    assert.equal(duplicate, null);
    assert.equal(generationCalls, 1);
    finishGeneration("One boundary from the committed delivery.");
    assert.equal((await first).text, "One boundary from the committed delivery.");
  } finally {
    Commentary.exists = originalExists;
    Commentary.create = originalCreate;
  }
});

test("durable worker processes >24 queued jobs without dropping any and caps concurrency", async () => {
  const totalJobs = 30;
  const store = makeInMemoryJobStore(
    Array.from({ length: totalJobs }, (_, i) => ({
      matchId: "demo",
      cycleId: 2,
      seq: i + 1,
      delivery: { ...ball, seq: i + 1 },
    })),
  );
  const commentaryDocs = new Map();
  let active = 0;
  let maxActive = 0;
  const broadcasts = [];

  const worker = createCommentaryWorker({
    jobModel: store,
    commentaryModel: {
      exists: async ({ matchId, cycleId, seq }) => commentaryDocs.has(`${matchId}:${cycleId}:${seq}`) ? { _id: "1" } : null,
      create: async (doc) => {
        const key = `${doc.matchId}:${doc.cycleId}:${doc.seq}`;
        if (commentaryDocs.has(key)) {
          const err = new Error("dup");
          err.code = 11000;
          throw err;
        }
        const saved = { ...doc, createdAt: new Date("2026-01-01T00:00:00.000Z") };
        commentaryDocs.set(key, saved);
        return saved;
      },
    },
    matchModel: {
      findOne: () => ({ select: () => ({ lean: async () => ({ cycleId: 2 }) }) }),
    },
    generate: async (committed) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return `Ball ${committed.seq} line.`;
    },
    broadcastGenerated: (matchId, evt) => broadcasts.push(evt.seq),
    maxConcurrency: 2,
    pollIntervalMs: 0,
  });

  worker.start();
  await worker.flush();
  await worker.stop();

  assert.equal(maxActive, 2);
  assert.equal(commentaryDocs.size, totalJobs);
  assert.equal(store.jobs.every((j) => j.status === "completed"), true);
  assert.equal(broadcasts.length, totalJobs);
});

test("process restart recovery reclaims stale processing leases and skips already-persisted commentary", async () => {
  let currentNow = 100_000;
  const store = makeInMemoryJobStore([
    // Stale crashed job (lease expired) where commentary was NOT persisted yet.
    {
      matchId: "demo",
      cycleId: 2,
      seq: 10,
      delivery: { ...ball, seq: 10 },
      status: "processing",
      attempts: 1,
      leaseUntil: new Date(90_000),
    },
    // Stale crashed job where commentary WAS already persisted before crash.
    {
      matchId: "demo",
      cycleId: 2,
      seq: 11,
      delivery: { ...ball, seq: 11 },
      status: "processing",
      attempts: 1,
      leaseUntil: new Date(90_000),
    },
    // Historical cycle job recovered late -> must persist to cycle 1, NOT broadcast to cycle 2!
    {
      matchId: "demo",
      cycleId: 1,
      seq: 12,
      delivery: { ...ball, cycleId: 1, seq: 12 },
      status: "pending",
      attempts: 0,
    },
  ]);

  const commentaryDocs = new Map([
    ["demo:2:11", { matchId: "demo", cycleId: 2, seq: 11, text: "Already saved", createdAt: new Date() }],
  ]);
  const generatedSeqs = [];
  const broadcasts = [];

  const worker = createCommentaryWorker({
    jobModel: store,
    commentaryModel: {
      exists: async ({ matchId, cycleId, seq }) => commentaryDocs.has(`${matchId}:${cycleId}:${seq}`) ? { _id: "1" } : null,
      create: async (doc) => {
        const saved = { ...doc, createdAt: new Date("2026-01-01T00:00:00.000Z") };
        commentaryDocs.set(`${doc.matchId}:${doc.cycleId}:${doc.seq}`, saved);
        return saved;
      },
    },
    matchModel: {
      findOne: () => ({ select: () => ({ lean: async () => ({ cycleId: 2 }) }) }),
    },
    generate: async (committed) => {
      generatedSeqs.push(`${committed.cycleId}:${committed.seq}`);
      return `Recovered ${committed.seq}.`;
    },
    broadcastGenerated: (matchId, evt) => broadcasts.push(`${evt.cycleId}:${evt.seq}`),
    pollIntervalMs: 0,
    now: () => new Date(currentNow),
  });

  worker.start();
  await worker.flush();
  await worker.stop();

  assert.deepEqual(generatedSeqs, ["2:10", "1:12"]); // seq 11 skipped Gemini!
  assert.deepEqual(broadcasts, ["2:10"]); // cycle 1 job did NOT leak onto cycle 2 WebSocket!
  assert.equal(commentaryDocs.has("demo:1:12"), true);
  assert.equal(store.jobs.every((j) => j.status === "completed"), true);
});

test("Gemini failure immediately persists and broadcasts a delivery-only fallback", async () => {
  let currentNow = 10_000;
  const store = makeInMemoryJobStore([
    {
      matchId: "demo",
      cycleId: 2,
      seq: 55,
      delivery: { ...ball, seq: 55 },
      status: "pending",
      attempts: 0,
      maxAttempts: 3,
      nextRetryAt: new Date(0),
    },
  ]);
  const saved = [];
  const broadcasts = [];
  let generateCalls = 0;

  const worker = createCommentaryWorker({
    jobModel: store,
    commentaryModel: {
      exists: async () => null,
      create: async (doc) => { const value = { ...doc, createdAt: new Date(currentNow) }; saved.push(value); return value; },
    },
    matchModel: {
      findOne: () => ({ select: () => ({ lean: async () => ({ cycleId: 2 }) }) }),
    },
    generate: async () => {
      generateCalls += 1;
      const err = new CommentaryUnavailableError("timeout_or_abort", { status: 504, requestId: "req_retry_1" });
      err.message = "secret_api_key_must_not_leak";
      throw err;
    },
    broadcastGenerated: (_id, event) => broadcasts.push(event),
    pollIntervalMs: 0,
    baseRetryDelayMs: 1_000,
    maxRetryDelayMs: 10_000,
    now: () => new Date(currentNow),
    logger: { error() {} },
  });

  // No retry delay: a readable line is stored on the first provider failure.
  await worker.flush();
  assert.equal(store.jobs[0].status, "completed");
  assert.equal(store.jobs[0].attempts, 1);
  assert.equal(generateCalls, 1);
  assert.deepEqual(store.jobs[0].lastError, {
    category: "timeout_or_abort",
    status: 504,
    requestId: "req_retry_1",
  });
  assert.equal(saved[0].text, "Batter and Bowler: the delivery adds 4 runs.");
  assert.equal(broadcasts.length, 1);
  assert.doesNotMatch(JSON.stringify(saved), /secret_api_key/);
});

test("stale worker cannot overwrite a newer worker lease or emit duplicate broadcast", async () => {
  let currentNow = 10_000;
  const store = makeInMemoryJobStore([
    { matchId: "demo", cycleId: 2, seq: 88, delivery: { ...ball, seq: 88 } },
  ]);
  const commentaryDocs = new Map();
  const broadcasts = [];
  let releaseWorkerA;
  const workerAPending = new Promise((resolve) => { releaseWorkerA = resolve; });

  const commentaryModel = {
    exists: async ({ matchId, cycleId, seq }) => commentaryDocs.has(`${matchId}:${cycleId}:${seq}`) ? { _id: "1" } : null,
    create: async (doc) => {
      const key = `${doc.matchId}:${doc.cycleId}:${doc.seq}`;
      if (commentaryDocs.has(key)) {
        const err = new Error("dup");
        err.code = 11000;
        throw err;
      }
      const saved = { ...doc, createdAt: new Date("2026-01-01T00:00:00.000Z") };
      commentaryDocs.set(key, saved);
      return saved;
    },
  };
  const matchModel = {
    findOne: () => ({ select: () => ({ lean: async () => ({ cycleId: 2 }) }) }),
  };

  const workerA = createCommentaryWorker({
    jobModel: store,
    commentaryModel,
    matchModel,
    workerId: "worker-a",
    leaseMs: 5_000,
    pollIntervalMs: 0,
    now: () => new Date(currentNow),
    generate: async () => {
      await workerAPending;
      return "Stale worker A line.";
    },
    broadcastGenerated: (matchId, evt) => broadcasts.push(`A:${evt.seq}`),
  });

  const workerB = createCommentaryWorker({
    jobModel: store,
    commentaryModel,
    matchModel,
    workerId: "worker-b",
    leaseMs: 5_000,
    pollIntervalMs: 0,
    now: () => new Date(currentNow),
    generate: async () => "Fresh worker B line.",
    broadcastGenerated: (matchId, evt) => broadcasts.push(`B:${evt.seq}`),
  });

  // Worker A claims job, then stalls past lease expiry.
  workerA.notify();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.jobs[0].workerId, "worker-a");
  assert.equal(store.jobs[0].attempts, 1);

  // Lease expires; Worker B reclaims and completes the job.
  currentNow = 20_000;
  await workerB.flush();
  assert.equal(store.jobs[0].workerId, "worker-b");
  assert.equal(store.jobs[0].status, "completed");
  assert.deepEqual(broadcasts, ["B:88"]);

  // Worker A wakes up late -> fenced out; does not overwrite or broadcast.
  releaseWorkerA();
  await workerA.flush();
  assert.equal(store.jobs[0].workerId, "worker-b");
  assert.equal(store.jobs[0].status, "completed");
  assert.deepEqual(broadcasts, ["B:88"]);
  assert.equal(commentaryDocs.get("demo:2:88").text, "Fresh worker B line.");
});

test("provider auth and quota errors also settle with fallbacks", async () => {
  let currentNow = 10_000;
  const store = makeInMemoryJobStore([
    { matchId: "demo", cycleId: 2, seq: 90, delivery: { ...ball, seq: 90 } },
    { matchId: "demo", cycleId: 2, seq: 91, delivery: { ...ball, seq: 91 } },
  ]);
  let calls90 = 0;
  let calls91 = 0;

  const worker = createCommentaryWorker({
    jobModel: store,
    commentaryModel: { exists: async () => null, create: async (doc) => ({ ...doc, createdAt: new Date(currentNow) }) },
    matchModel: { findOne: () => ({ select: () => ({ lean: async () => ({ cycleId: 2 }) }) }) },
    pollIntervalMs: 0,
    baseRetryDelayMs: 1_000,
    maxRetryDelayMs: 15_000,
    now: () => new Date(currentNow),
    logger: { error() {} },
    generate: async (committed) => {
      if (committed.seq === 90) {
        calls90 += 1;
        throw new CommentaryUnavailableError("provider_http_failure", { status: 401 });
      }
      calls91 += 1;
      throw new CommentaryUnavailableError("provider_http_failure", { status: 429 });
    },
  });

  await worker.flush();
  // Both provider failure types settle immediately with persisted fallback lines.
  assert.equal(calls90, 1);
  assert.equal(store.jobs[0].status, "completed");
  assert.equal(store.jobs[0].attempts, 1);

  assert.equal(calls91, 1);
  assert.equal(store.jobs[1].status, "completed");
});

test("fallback text reports only committed delivery values", () => {
  assert.equal(buildFallbackCommentary({ ...ball, isWicket: true, wicketType: "bowled" }), "Batter is out to Bowler (bowled).");
  assert.equal(buildFallbackCommentary({ ...ball, totalRuns: 2, runs: 0, extras: 2, extraType: "wide" }), "Bowler delivers a wide; the ball adds 2 runs.");
});
