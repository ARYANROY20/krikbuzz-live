// Shared format rules and scoreboard helpers for T20, ODI, and TEST matches.

export const FORMAT_CONFIG = {
  T20: { maxOvers: 20, maxInnings: 2 },
  ODI: { maxOvers: 50, maxInnings: 2 },
  TEST: { maxOvers: null, maxInnings: 4 },
};

export const getFormatConfig = (format = "T20") => {
  return FORMAT_CONFIG[format] ?? FORMAT_CONFIG.T20;
};

export const getEffectiveMaxOvers = (match) => {
  if (match.format === "TEST") {
    return match.maxOvers ?? null;
  }

  return match.maxOvers ?? getFormatConfig(match.format).maxOvers;
};

export const formatOvers = (legalBalls = 0) => {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
};

export const calculateRunRate = (runs = 0, legalBalls = 0) => {
  return legalBalls > 0 ? Number((runs / (legalBalls / 6)).toFixed(2)) : 0;
};

export const buildInitialInnings = ({
  format = "T20",
  teamAName,
  teamBName,
}) => {
  const { maxInnings } = getFormatConfig(format);
  const innings = [];

  for (let i = 1; i <= maxInnings; i += 1) {
    const teamABats = i % 2 === 1;

    innings.push({
      inningsNumber: i,
      battingTeam: teamABats ? teamAName : teamBName,
      bowlingTeam: teamABats ? teamBName : teamAName,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      target: null,
      status: i === 1 ? "live" : "upcoming",
      completionReason: null,
    });
  }

  return innings;
};

export const getCurrentInningsDoc = (match) => {
  if (!Array.isArray(match.innings) || match.innings.length === 0) {
    return null;
  }

  return (
    match.innings.find((item) => item.inningsNumber === match.currentInnings) ||
    null
  );
};

// Build a non-persistent view of the active innings for legacy Match documents
// created before the `innings` array was introduced.
export const resolveActiveInningsSnapshot = (match) => {
  const current = getCurrentInningsDoc(match);

  if (current) {
    return current;
  }

  const battingTeam =
    match.currentInnings % 2 === 1 ? match.teamA?.name : match.teamB?.name;
  const bowlingTeam =
    match.currentInnings % 2 === 1 ? match.teamB?.name : match.teamA?.name;

  return {
    inningsNumber: match.currentInnings ?? 1,
    battingTeam: battingTeam ?? "Team A",
    bowlingTeam: bowlingTeam ?? "Team B",
    runs: match.runs ?? 0,
    wickets: match.wickets ?? 0,
    legalBalls: match.legalBalls ?? 0,
    target: match.target ?? null,
    status: match.status ?? "upcoming",
    completionReason: null,
  };
};
