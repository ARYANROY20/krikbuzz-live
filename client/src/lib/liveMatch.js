import { fetchBallHistory, fetchMatches } from "./chatApi.js";

export const emptyBallState = (matchId) => ({ matchId, balls: [], lastSeq: 0 });

const createdAtTimestamp = (match) => {
  const timestamp = Date.parse(match?.createdAt ?? "");
  return Number.isNaN(timestamp) ? Number.NEGATIVE_INFINITY : timestamp;
};

export const selectMatchId = (matches, currentMatchId = null, preferredLiveMatchId = null) => {
  const available = Array.isArray(matches) ? matches : [];
  const liveMatches = available.filter((match) => match.status === "live");
  const candidates = liveMatches.length > 0 ? liveMatches : available;
  const preferredLiveMatch = liveMatches.find((match) => match.matchId === preferredLiveMatchId);

  if (preferredLiveMatch) return preferredLiveMatch.matchId;

  if (liveMatches.length > 0 && liveMatches.some((match) => match.matchId === currentMatchId)) {
    return currentMatchId;
  }
  if (liveMatches.length === 0 && available.some((match) => match.matchId === currentMatchId)) {
    return currentMatchId;
  }

  return candidates.reduce((latest, match) => (
    !latest || createdAtTimestamp(match) > createdAtTimestamp(latest) ? match : latest
  ), null)?.matchId ?? null;
};

export const getMatchStatusLabel = (status) => {
  if (status === "live") return "Live";
  if (status === "completed") return "Completed";
  if (status === "upcoming") return "Upcoming";
  return "Status unavailable";
};

export const getFeedConnectionLabel = (connection) => {
  if (connection === "connected") return "Connected";
  if (connection === "connecting" || connection === "reconnecting") return "Connecting";
  return "Disconnected";
};

export const appendBallEvents = (state, incoming) => {
  const bySeq = new Map(state.balls.map((ball) => [ball.seq, ball]));
  for (const ball of incoming) {
    if (ball?.matchId === state.matchId && Number.isSafeInteger(ball.seq) && ball.seq > state.lastSeq) {
      bySeq.set(ball.seq, ball);
    }
  }

  const ordered = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
  const appended = [];
  let lastSeq = state.lastSeq;
  for (const ball of ordered) {
    if (ball.seq <= lastSeq) continue;
    if (ball.seq !== lastSeq + 1) break;
    appended.push(ball);
    lastSeq = ball.seq;
  }
  return { ...state, balls: [...state.balls, ...appended], lastSeq };
};

export const loadLiveMatch = async (matchId, {
  getMatches = fetchMatches,
  getBalls = fetchBallHistory,
} = {}) => {
  const result = await getMatches();
  const matches = Array.isArray(result?.matches) ? result.matches : [];
  const match = matches.find((item) => item.matchId === matchId);
  if (!match) return { matches, match: null, ballState: emptyBallState(matchId) };
  const history = await getBalls(matchId, 0, { cycleId: match.cycleId ?? 1 });
  const currentCycleBalls = [...(history?.balls ?? [])].sort((a, b) => a.seq - b.seq);
  const lastSeq = Math.max(Number.isSafeInteger(match.lastSeq) ? match.lastSeq : 0, ...currentCycleBalls.map((ball) => ball.seq));
  const ballState = { ...emptyBallState(matchId), balls: currentCycleBalls, lastSeq };
  return { matches, match, ballState };
};

export const replayMissedBalls = async (matchId, state, getBalls = fetchBallHistory) => {
  const history = await getBalls(matchId, state.lastSeq);
  return appendBallEvents(state, history?.balls ?? []);
};

const legalDelivery = (ball) => !["wide", "no-ball"].includes(ball.extraType);
const formatOvers = (legalBalls) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

const scoreInnings = (record, balls) => {
  if (balls.length === 0) {
    const legalBalls = Number(record.legalBalls) || 0;
    return {
      ...record,
      runs: Number(record.runs) || 0,
      wickets: Number(record.wickets) || 0,
      legalBalls,
      overs: formatOvers(legalBalls),
      runRate: legalBalls ? Number(((Number(record.runs) || 0) * 6 / legalBalls).toFixed(2)) : 0,
      progression: [{ over: 0, runs: 0 }],
      extras: null,
      batters: [],
      bowlers: [],
    };
  }

  const batters = new Map();
  const bowlers = new Map();
  const overStatsByBowler = new Map();
  const extras = { total: 0, wide: 0, noBall: 0, bye: 0, legBye: 0 };
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const runsByOver = new Map();

  for (const ball of balls) {
    const batter = batters.get(ball.batter) ?? { name: ball.batter, runs: 0, balls: 0, fours: 0, sixes: 0 };
    batter.runs += Number(ball.runs) || 0;
    if (ball.extraType !== "wide") batter.balls += 1;
    if (ball.runs === 4) batter.fours += 1;
    if (ball.runs === 6) batter.sixes += 1;
    batters.set(ball.batter, batter);

    const bowler = bowlers.get(ball.bowler) ?? { name: ball.bowler, legalBalls: 0, runs: 0, wickets: 0 };
    if (legalDelivery(ball)) {
      bowler.legalBalls += 1;
      legalBalls += 1;
    }
    const concededExtras = ["bye", "leg-bye"].includes(ball.extraType) ? 0 : Number(ball.extras) || 0;
    const conceded = (Number(ball.runs) || 0) + concededExtras;
    bowler.runs += conceded;
    const overKey = `${ball.bowler}:${ball.over}`;
    const overStats = overStatsByBowler.get(overKey) ?? { bowler: ball.bowler, runs: 0, legalBalls: 0 };
    overStats.runs += conceded;
    if (legalDelivery(ball)) overStats.legalBalls += 1;
    overStatsByBowler.set(overKey, overStats);
    const bowlerWicket = ball.isWicket && !["run out", "retired hurt", "obstructing the field", "timed out"].includes(String(ball.wicketType).toLowerCase());
    if (bowlerWicket) bowler.wickets += 1;
    bowlers.set(ball.bowler, bowler);

    runs += Number(ball.totalRuns) || 0;
    runsByOver.set(ball.over, (runsByOver.get(ball.over) ?? 0) + (Number(ball.totalRuns) || 0));
    if (ball.isWicket) wickets += 1;
    const extraAmount = Number(ball.extras) || 0;
    extras.total += extraAmount;
    if (ball.extraType === "wide") extras.wide += extraAmount;
    if (ball.extraType === "no-ball") extras.noBall += extraAmount;
    if (ball.extraType === "bye") extras.bye += extraAmount;
    if (ball.extraType === "leg-bye") extras.legBye += extraAmount;
  }

  const batterRows = [...batters.values()].map((batter) => ({
    ...batter,
    strikeRate: batter.balls ? Number((batter.runs * 100 / batter.balls).toFixed(1)) : 0,
  }));
  const bowlerRows = [...bowlers.values()].map((bowler) => ({
    ...bowler,
    overs: formatOvers(bowler.legalBalls),
    maidens: [...overStatsByBowler.values()].filter((over) => over.bowler === bowler.name && over.legalBalls === 6 && over.runs === 0).length,
    economy: bowler.legalBalls ? Number((bowler.runs * 6 / bowler.legalBalls).toFixed(2)) : 0,
  }));

  return {
    ...record,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0,
    progression: [...runsByOver.entries()].sort(([a], [b]) => a - b).reduce((points, [over, overRuns]) => {
      points.push({ over: Number(over) + 1, runs: points.at(-1).runs + overRuns });
      return points;
    }, [{ over: 0, runs: 0 }]),
    extras,
    batters: batterRows,
    bowlers: bowlerRows,
  };
};

export const buildMatchView = (match, allBalls = []) => {
  if (!match) return null;
  const cycleId = match.cycleId ?? 1;
  const balls = allBalls
    .filter((ball) => ball.matchId === match.matchId && (ball.cycleId ?? 1) === cycleId)
    .sort((a, b) => a.seq - b.seq);
  const records = Array.isArray(match.innings) && match.innings.length > 0
    ? match.innings
    : [{
      inningsNumber: match.currentInnings ?? 1,
      battingTeam: (match.currentInnings ?? 1) % 2 ? match.teamA?.name : match.teamB?.name,
      bowlingTeam: (match.currentInnings ?? 1) % 2 ? match.teamB?.name : match.teamA?.name,
      runs: match.runs ?? 0,
      wickets: match.wickets ?? 0,
      legalBalls: match.legalBalls ?? 0,
      target: match.target ?? null,
      status: match.status,
    }];
  const innings = records.map((record) => scoreInnings(
    record,
    balls.filter((ball) => ball.innings === record.inningsNumber),
  ));
  const currentInnings = innings.find((item) => item.inningsNumber === match.currentInnings) ?? innings.at(-1) ?? null;
  const latestBalls = currentInnings
    ? balls.filter((ball) => ball.innings === currentInnings.inningsNumber).slice(-6)
    : [];
    const inningsBalls = currentInnings
  ? balls.filter((ball) => ball.innings === currentInnings.inningsNumber)
  : [];
const stand = inningsBalls.slice(inningsBalls.findLastIndex((ball) => ball.isWicket) + 1);
const partnership = {
  runs: stand.reduce((total, ball) => total + ball.totalRuns, 0),
  balls: stand.filter((ball) => !["wide", "no-ball"].includes(ball.extraType)).length,
};
  const teamScores = [match.teamA, match.teamB].filter(Boolean).map((team) => {
    const teamInnings = innings.filter((item) => item.battingTeam === team.name);
    const latest = teamInnings.at(-1);
    if (match.format === "TEST" && teamInnings.length > 1) {
      const runs = teamInnings.reduce((total, item) => total + item.runs, 0);
      const wickets = teamInnings.reduce((total, item) => total + item.wickets, 0);
      const legalBalls = teamInnings.reduce((total, item) => total + item.legalBalls, 0);
      return { ...team, score: { runs, wickets, legalBalls, overs: formatOvers(legalBalls), runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0 } };
    }
    return { ...team, score: latest ?? { runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 } };
  });
  const firstInnings = innings.find((item) => item.inningsNumber === 1);
  const limitedOversChase = match.format !== "TEST" && currentInnings?.inningsNumber === 2;
  const target = currentInnings?.target ?? (limitedOversChase && firstInnings ? firstInnings.runs + 1 : null);

  return {
    ...match,
    innings,
    currentInnings,
    teamScores,
    target,
    partnership,
    latestBalls: latestBalls.map((ball) => ({
      seq: ball.seq,
      label: `${Number(ball.over)}.${ball.ball}`,
      outcome: ball.isWicket ? "W" : String(ball.totalRuns),
      runs: ball.totalRuns,
    })),
  };
};
