import test from "node:test";
import assert from "node:assert/strict";
import {
  appendBallEvents,
  buildMatchView,
  emptyBallState,
  getFeedConnectionLabel,
  getMatchStatusLabel,
  loadLiveMatch,
  replayMissedBalls,
  selectMatchId,
} from "./liveMatch.js";
import { fetchBallHistory, fetchMatches } from "./chatApi.js";

const match = {
  matchId: "demo",
  cycleId: 2,
  currentInnings: 2,
  format: "T20",
  maxOvers: 20,
  target: 201,
  status: "live",
  teamA: { name: "India", shortName: "IND" },
  teamB: { name: "Australia", shortName: "AUS" },
  innings: [
    { inningsNumber: 1, battingTeam: "Australia", bowlingTeam: "India", runs: 200, wickets: 5, legalBalls: 120, target: null },
    { inningsNumber: 2, battingTeam: "India", bowlingTeam: "Australia", runs: 0, wickets: 0, legalBalls: 0, target: 201 },
  ],
};

const deliveries = [
  { matchId: "demo", cycleId: 1, innings: 2, seq: 1, over: 0, ball: 1, batter: "Old", bowler: "Past", runs: 6, extras: 0, extraType: null, totalRuns: 6, isWicket: false },
  { matchId: "demo", cycleId: 2, innings: 2, seq: 121, over: 0, ball: 1, batter: "A Batter", bowler: "A Bowler", runs: 0, extras: 1, extraType: "wide", totalRuns: 1, isWicket: false },
  { matchId: "demo", cycleId: 2, innings: 2, seq: 122, over: 0, ball: 1, batter: "A Batter", bowler: "A Bowler", runs: 4, extras: 0, extraType: null, totalRuns: 4, isWicket: false },
  { matchId: "demo", cycleId: 2, innings: 2, seq: 123, over: 0, ball: 2, batter: "B Batter", bowler: "A Bowler", runs: 1, extras: 1, extraType: "no-ball", totalRuns: 2, isWicket: true, wicketType: "bowled" },
];

test("match selection prefers the newest live match and retains a live selection", () => {
  const matches = [
    { matchId: "old-live", status: "live", createdAt: "2026-12-01T00:00:00Z" },
    { matchId: "completed", status: "completed", createdAt: "2026-12-20T00:00:00Z" },
    { matchId: "new-live", status: "live", createdAt: "2026-12-25T00:00:00Z" },
  ];
  assert.equal(selectMatchId(matches), "new-live");
  assert.equal(selectMatchId(matches, "old-live"), "old-live");
  assert.equal(selectMatchId(matches, "completed"), "new-live");
});

test("configured live demo match wins over newer integration-test matches", () => {
  const preferredMatchId = "ca-vs-cb-t20-2026-12-27";
  const matches = [
    { matchId: preferredMatchId, status: "live", createdAt: "2026-12-26T00:00:00Z" },
    { matchId: "integration-test-newest", status: "live", createdAt: "2026-12-27T00:00:00Z" },
  ];

  assert.equal(selectMatchId(matches, "integration-test-newest", preferredMatchId), preferredMatchId);
});

test("selection falls back when the configured demo is absent or completed", () => {
  const preferredMatchId = "ca-vs-cb-t20-2026-12-27";
  const liveMatches = [
    { matchId: "selected-live", status: "live", createdAt: "2026-12-20T00:00:00Z" },
    { matchId: "newest-live", status: "live", createdAt: "2026-12-26T00:00:00Z" },
  ];
  const withCompletedPreferred = [
    ...liveMatches,
    { matchId: preferredMatchId, status: "completed", createdAt: "2026-12-27T00:00:00Z" },
  ];

  assert.equal(selectMatchId(liveMatches, "selected-live", preferredMatchId), "selected-live");
  assert.equal(selectMatchId(withCompletedPreferred, "selected-live", preferredMatchId), "selected-live");
  assert.equal(selectMatchId(withCompletedPreferred, null, preferredMatchId), "newest-live");
});

test("match selection retains a valid choice when no live match exists", () => {
  const matches = [
    { matchId: "older", status: "completed", createdAt: "2026-12-01T00:00:00Z" },
    { matchId: "newer", status: "upcoming", createdAt: "2026-12-25T00:00:00Z" },
  ];
  assert.equal(selectMatchId(matches, "older"), "older");
  assert.equal(selectMatchId(matches), "newer");
  assert.equal(selectMatchId([], "missing"), null);
});

test("match status and WebSocket connection labels are displayed independently", () => {
  assert.equal(getMatchStatusLabel("completed"), "Completed");
  assert.equal(getMatchStatusLabel("live"), "Live");
  assert.equal(getFeedConnectionLabel("connected"), "Connected");
  assert.equal(getFeedConnectionLabel("connecting"), "Connecting");
  assert.equal(getFeedConnectionLabel("reconnecting"), "Connecting");
  assert.equal(getFeedConnectionLabel("disconnected"), "Disconnected");
  assert.notEqual(getMatchStatusLabel("completed"), "Live");
});

test("initial loading uses match listing and ball history and builds persisted scoreboard", async () => {
  const calls = [];
  const loaded = await loadLiveMatch("demo", {
    getMatches: async () => ({ count: 1, matches: [match] }),
    getBalls: async (id, since, options) => { calls.push([id, since, options]); return { balls: [deliveries[1], deliveries[2]] }; },
  });
  assert.equal(loaded.match.matchId, "demo");
  assert.deepEqual(calls, [["demo", 0, { cycleId: 2 }]]);
  assert.equal(loaded.ballState.lastSeq, 122);
  assert.deepEqual(loaded.ballState.balls.map((ball) => ball.seq), [121, 122]);
  const view = buildMatchView({ ...loaded.match, cycleId: 2 }, loaded.ballState.balls);
  assert.equal(view.teamScores.find((team) => team.name === "India").score.runs, 5);
  assert.equal(view.currentInnings.overs, "0.1");
});

test("persisted ball events update score, wickets, extras, rates, over labels, and innings", () => {
  const state = appendBallEvents({ ...emptyBallState("demo"), lastSeq: 120 }, deliveries.slice(1));
  const view = buildMatchView(match, state.balls);
  assert.equal(view.currentInnings.runs, 7);
  assert.equal(view.currentInnings.wickets, 1);
  assert.equal(view.currentInnings.legalBalls, 1);
  assert.equal(view.currentInnings.overs, "0.1");
  assert.equal(view.currentInnings.runRate, 42);
  assert.deepEqual(view.currentInnings.extras, { total: 2, wide: 1, noBall: 1, bye: 0, legBye: 0 });
  assert.deepEqual(view.latestBalls.map(({ label, outcome }) => [label, outcome]), [["0.1", "1"], ["0.1", "4"], ["0.2", "W"]]);
  assert.equal(view.innings[0].runs, 200);
  assert.equal(view.teamScores.find((team) => team.name === "India").score.runs, 7);
});

test("overs advance only on six legal deliveries and show the active innings", () => {
  const sixBalls = Array.from({ length: 6 }, (_, index) => ({
    matchId: "demo", cycleId: 2, innings: 2, seq: index + 1, over: 0, ball: index + 1,
    batter: "A Batter", bowler: "A Bowler", runs: 1, extras: 0, extraType: null,
    totalRuns: 1, isWicket: false,
  }));
  const view = buildMatchView(match, sixBalls);
  assert.equal(view.currentInnings.inningsNumber, 2);
  assert.equal(view.currentInnings.overs, "1.0");
  assert.equal(view.currentInnings.runs, 6);
});

test("duplicate sequence events are ignored while the next sequence is applied once", () => {
  const first = appendBallEvents({ ...emptyBallState("demo"), lastSeq: 120 }, [deliveries[1]]);
  const duplicate = { ...deliveries[1], totalRuns: 99 };
  const updated = appendBallEvents(first, [duplicate, deliveries[2]]);
  assert.equal(updated.lastSeq, 122);
  assert.deepEqual(updated.balls.map((ball) => ball.seq), [121, 122]);
  assert.equal(buildMatchView(match, updated.balls).currentInnings.runs, 5);
});

test("sequence gaps wait for missed-ball replay and resume from the global seq", async () => {
  const initial = { matchId: "demo", balls: [deliveries[1]], lastSeq: 121 };
  const outOfOrder = appendBallEvents(initial, [deliveries[3]]);
  assert.equal(outOfOrder.lastSeq, 121);
  let since;
  const replayed = await replayMissedBalls("demo", outOfOrder, async (_id, requestedSince) => {
    since = requestedSince;
    return { balls: deliveries.slice(2, 4) };
  });
  assert.equal(since, 121);
  assert.equal(replayed.lastSeq, 123);
  assert.deepEqual(replayed.balls.map((ball) => ball.seq), [121, 122, 123]);
});

test("missing match returns an explicit empty state and network errors surface", async () => {
  const empty = await loadLiveMatch("demo", { getMatches: async () => ({ matches: [] }) });
  assert.equal(empty.match, null);
  assert.equal(empty.ballState.lastSeq, 0);
  await assert.rejects(loadLiveMatch("demo", { getMatches: async () => { throw new Error("offline"); } }), /offline/);
});

test("match and ball clients use the existing response routes and since sequence", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return { ok: true, json: async () => calls.length === 1 ? { count: 1, matches: [match] } : { balls: [deliveries[2]] } };
  };
  const listed = await fetchMatches({ fetchImpl });
  const replay = await fetchBallHistory("demo", 121, { fetchImpl });
  assert.equal(listed.matches[0].matchId, "demo");
  assert.equal(replay.balls[0].seq, 122);
  assert.match(calls[0], /\/api\/matches$/);
  assert.match(calls[1], /\/api\/matches\/demo\/balls\?since=121$/);
});
