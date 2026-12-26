import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDemoMatchDocument,
  createMatchIfNotExists,
  parseDemoMatchArgs,
} from "./demoMatchConfig.js";

test("demo match argument defaults preserve India versus Australia T20", () => {
  const config = parseDemoMatchArgs([]);
  assert.deepEqual(config, {
    matchId: "demo",
    format: "T20",
    maxOvers: 20,
    teamA: { name: "India", shortName: "IND" },
    teamB: { name: "Australia", shortName: "AUS" },
  });
});

test("positional arguments support a CA versus CB T20 match", () => {
  const config = parseDemoMatchArgs([
    "ca-vs-cb-t20-2026-12-27", "T20", "20", "CA", "CA", "CB", "CB",
  ]);
  const document = buildDemoMatchDocument(config);

  assert.equal(document.matchId, "ca-vs-cb-t20-2026-12-27");
  assert.equal(document.format, "T20");
  assert.equal(document.maxOvers, 20);
  assert.equal(document.status, "live");
  assert.equal(document.currentInnings, 1);
  assert.deepEqual(document.teamA, { name: "CA", shortName: "CA" });
  assert.deepEqual(document.teamB, { name: "CB", shortName: "CB" });
  assert.deepEqual(document.innings, [
    {
      inningsNumber: 1,
      battingTeam: "CA",
      bowlingTeam: "CB",
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      target: null,
      status: "live",
      completionReason: null,
    },
    {
      inningsNumber: 2,
      battingTeam: "CB",
      bowlingTeam: "CA",
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      target: null,
      status: "upcoming",
      completionReason: null,
    },
  ]);
});

test("argument validation rejects invalid format, overs, and partial team details", () => {
  assert.throws(() => parseDemoMatchArgs(["new", "T10"]), /Invalid format/);
  assert.throws(() => parseDemoMatchArgs(["new", "T20", "0"]), /maxOvers/);
  assert.throws(() => parseDemoMatchArgs(["new", "T20", "20", "CA"]), /all four team arguments/);
});

test("existing match ID is skipped without attempting a create", async () => {
  const existingMatch = { matchId: "already-there", status: "completed" };
  let createCalls = 0;
  const MatchModel = {
    findOne: async ({ matchId }) => matchId === existingMatch.matchId ? existingMatch : null,
    create: async () => { createCalls += 1; throw new Error("should not create"); },
  };

  const result = await createMatchIfNotExists(MatchModel, { matchId: "already-there" });
  assert.deepEqual(result, { created: false, match: existingMatch });
  assert.equal(createCalls, 0);
});

test("unused match ID creates exactly one new document", async () => {
  let createCalls = 0;
  const MatchModel = {
    findOne: async () => null,
    create: async (document) => { createCalls += 1; return document; },
  };
  const document = { matchId: "new-id" };

  const result = await createMatchIfNotExists(MatchModel, document);
  assert.deepEqual(result, { created: true, match: document });
  assert.equal(createCalls, 1);
});
