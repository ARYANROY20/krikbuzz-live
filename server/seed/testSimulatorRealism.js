import test from "node:test";
import assert from "node:assert/strict";
import { deriveSimulatorPlayers } from "../services/matchSimulator.js";

test("simulator changes striker on odd runs and replaces a dismissed batter", () => {
  const indiaOpeners = ["Rohit Sharma", "Virat Kohli"];
  const afterSingle = deriveSimulatorPlayers({ battingTeam: "India", bowlingTeam: "Australia", over: 0, balls: [
    { batter: indiaOpeners[0], runs: 1, extras: 0, totalRuns: 1, isWicket: false, ball: 1 },
  ] });
  assert.equal(afterSingle.batter, indiaOpeners[1]);
  assert.equal(afterSingle.nonStriker, indiaOpeners[0]);

  const afterWicket = deriveSimulatorPlayers({ battingTeam: "India", bowlingTeam: "Australia", over: 0, balls: [
    { batter: indiaOpeners[0], runs: 1, extras: 0, totalRuns: 1, isWicket: false, ball: 1 },
    { batter: indiaOpeners[1], runs: 0, extras: 0, totalRuns: 0, isWicket: true, ball: 2 },
  ] });
  assert.equal(afterWicket.batter, "Shubman Gill");
  assert.notEqual(afterWicket.batter, indiaOpeners[1]);
});

test("one bowler stays in an over and the next over excludes the previous bowler", () => {
  const currentOver = deriveSimulatorPlayers({ battingTeam: "India", bowlingTeam: "Australia", over: 3, balls: [
    { over: 3, bowler: "Adam Zampa", batter: "Rohit Sharma", totalRuns: 0, isWicket: false, ball: 1 },
  ] });
  assert.equal(currentOver.bowler, "Adam Zampa");

  const nextOver = deriveSimulatorPlayers({ battingTeam: "India", bowlingTeam: "Australia", over: 4, balls: [
    { over: 3, bowler: "Adam Zampa", batter: "Rohit Sharma", totalRuns: 0, isWicket: false, ball: 6 },
  ] });
  assert.notEqual(nextOver.bowler, "Adam Zampa");
});
