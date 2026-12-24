import test from "node:test";
import assert from "node:assert/strict";
import {
  determineCompletionReason,
  finalizeLimitedOversResult,
} from "../services/ballEngine.js";

test("target reached on the first chase delivery completes immediately", () => {
  const match = {
    status: "live",
    innings: [{ inningsNumber: 1, runs: 0, battingTeam: "A" }],
  };
  const chase = {
    inningsNumber: 2,
    battingTeam: "B",
    runs: 1,
    wickets: 0,
    target: 1,
  };

  assert.equal(determineCompletionReason(chase, 20), "target_achieved");
  finalizeLimitedOversResult(match, chase);
  assert.equal(match.status, "completed");
  assert.equal(match.winner, "B");
  assert.equal(match.result, "B won by 10 wickets");
});

test("target reached with a wicket on the same delivery is still a chase win", () => {
  const chase = { runs: 11, wickets: 1, target: 11 };
  assert.equal(determineCompletionReason(chase, 20), "target_achieved");
});

test("innings ends at ten wickets or the limited overs cap", () => {
  assert.equal(determineCompletionReason({ runs: 0, wickets: 10, legalBalls: 0 }, 20), "all_out");
  assert.equal(determineCompletionReason({ runs: 0, wickets: 0, legalBalls: 120 }, 20), "overs_completed");
});
