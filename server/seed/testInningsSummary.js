import test from "node:test";
import assert from "node:assert/strict";
import { generateAndSaveInningsSummary, parseThreeHighlights } from "../services/inningsSummaryService.js";

const innings = { inningsNumber: 1, battingTeam: "Alpha", runs: 7, wickets: 1, legalBalls: 3, status: "completed" };
const makeModels = () => {
  const writes = [];
  return {
    writes,
    MatchModel: {
      findOneAndUpdate: () => ({ lean: async () => ({ innings: [innings] }) }),
      updateOne: async (...args) => { writes.push(args); return { matchedCount: 1 }; },
    },
    BallModel: { find: () => ({ sort() { return this; }, select() { return this; }, lean: async () => [
      { batter: "Batter A", bowler: "Bowler B", runs: 5, totalRuns: 5, isWicket: false },
      { batter: "Batter C", bowler: "Bowler B", runs: 2, totalRuns: 2, isWicket: true },
    ] }) },
  };
};

test("summary parser accepts exactly three highlights", () => {
  assert.deepEqual(parseThreeHighlights("1. First\n- Second\n• Third"), ["First", "Second", "Third"]);
  assert.equal(parseThreeHighlights("Only one"), null);
});

test("AI innings summary stores three highlights once from stored deliveries", async () => {
  const models = makeModels();
  let calls = 0;
  const result = await generateAndSaveInningsSummary("demo", 3, 1, {
    ...models,
    generateText: async () => { calls += 1; return "First highlight\nSecond highlight\nThird highlight"; },
  });
  assert.equal(calls, 1);
  assert.equal(result.generatedByAI, true);
  assert.equal(result.highlights.length, 3);
  assert.equal(models.writes[0][1].$set["innings.$.summaryHighlights"].length, 3);
});

test("summary provider failure uses three stored-data highlights", async () => {
  const models = makeModels();
  const result = await generateAndSaveInningsSummary("demo", 3, 1, {
    ...models,
    generateText: async () => { throw new Error("provider unavailable"); },
  });
  assert.equal(result.generatedByAI, false);
  assert.equal(result.highlights.length, 3);
  assert.match(result.highlights[1], /Batter A top-scored with 5/);
});
