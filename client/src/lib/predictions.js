export const getPredictionContext = (matchView) => {
  const innings = matchView?.currentInnings;
  if (!matchView || !innings) return null;
  const legalBalls = innings.legalBalls ?? 0;
  const maxOvers = matchView.maxOvers;
  const over = Math.floor(legalBalls / 6) + (legalBalls % 6 === 0 ? 0 : 1);
  const locked = matchView.status !== "live" || innings.status !== "live" || innings.wickets >= 10 ||
    (Number.isInteger(maxOvers) && (legalBalls >= maxOvers * 6 || over >= maxOvers));
  return {
    matchId: matchView.matchId,
    cycleId: matchView.cycleId ?? 1,
    innings: innings.inningsNumber,
    over,
    locked,
    key: `${matchView.matchId}:${matchView.cycleId ?? 1}:${innings.inningsNumber}:${over}`,
  };
};

export const createPredictionSubmitter = (send) => {
  const inFlight = new Set();
  return async (context, bucket, token) => {
    if (inFlight.has(context.key)) return { duplicate: true };
    inFlight.add(context.key);
    try {
      return await send(context.matchId, { innings: context.innings, over: context.over, bucket }, token);
    } finally {
      inFlight.delete(context.key);
    }
  };
};

export const getPredictionAccess = (session, context) => {
  if (!session?.token) return "login-required";
  if (!context) return "unavailable";
  if (context.locked) return "locked";
  return "eligible";
};

export const readLeaderboard = async (matchId, fetcher) => {
  const result = await fetcher(matchId);
  return Array.isArray(result.leaderboard) ? result.leaderboard : [];
};

export const getLeaderboardState = ({ loading, error, rows }) => {
  if (loading) return "loading";
  if (error) return "error";
  return rows.length ? "ready" : "empty";
};
