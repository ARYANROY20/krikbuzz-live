import test from "node:test";
import assert from "node:assert/strict";
import Match from "../models/Match.js";
import Prediction from "../models/Prediction.js";
import { buildInitialInnings, calculateRunRate, formatOvers } from "../services/matchHelpers.js";
import { determineCompletionReason, finalizeLimitedOversResult } from "../services/ballEngine.js";
import { calculatePoints, getRunsBucket } from "../services/predictionService.js";

const teamA = { name: "Alpha", shortName: "ALP" };
const teamB = { name: "Beta", shortName: "BET" };

test("match schema accepts T20, ODI, and four-innings Test configurations", async () => {
  for (const [format, maxOvers, count] of [["T20", 20, 2], ["ODI", 50, 2], ["TEST", null, 4]]) {
    const match = new Match({ matchId: `rules-${format}`, format, maxOvers, teamA, teamB });
    assert.equal(await match.validate().then(() => true), true);
    assert.equal(buildInitialInnings({ format, teamAName: teamA.name, teamBName: teamB.name }).length, count);
  }
});

test("innings alternate batting and bowling teams", () => {
  const innings = buildInitialInnings({ format: "TEST", teamAName: "Alpha", teamBName: "Beta" });
  assert.deepEqual(innings.map((i) => [i.inningsNumber, i.battingTeam, i.bowlingTeam]), [
    [1, "Alpha", "Beta"], [2, "Beta", "Alpha"], [3, "Alpha", "Beta"], [4, "Beta", "Alpha"],
  ]);
});

test("over, run rate, target and match results are consistent", () => {
  assert.equal(formatOvers(121), "20.1");
  assert.equal(calculateRunRate(12, 6), 12);
  assert.equal(determineCompletionReason({ runs: 10, wickets: 0, legalBalls: 120 }, 20), "overs_completed");
  assert.equal(determineCompletionReason({ runs: 11, wickets: 1, legalBalls: 1, target: 11 }, 20), "target_achieved");

  const tied = { status: "live", innings: [{ inningsNumber: 1, runs: 10, battingTeam: "Alpha" }] };
  finalizeLimitedOversResult(tied, { inningsNumber: 2, battingTeam: "Beta", runs: 10, wickets: 10, target: 11 });
  assert.equal(tied.result, "Match tied");
  assert.equal(tied.winner, null);

  const chased = { status: "live", innings: [{ inningsNumber: 1, runs: 10, battingTeam: "Alpha" }] };
  finalizeLimitedOversResult(chased, { inningsNumber: 2, battingTeam: "Beta", runs: 11, wickets: 1, target: 11 });
  assert.equal(chased.result, "Beta won by 9 wickets");
  assert.equal(chased.status, "completed");
});

test("prediction points and buckets follow the configured scoring", () => {
  assert.deepEqual([getRunsBucket(5), getRunsBucket(6), getRunsBucket(11)], ["0-5", "6-10", "11+"]);
  assert.deepEqual([calculatePoints("6-10", "6-10"), calculatePoints("0-5", "6-10"), calculatePoints("0-5", "11+")], [10, 3, 0]);
  assert.deepEqual(Prediction.schema.indexes().find(([keys]) => keys.userId)?.[1], { unique: true });
});
