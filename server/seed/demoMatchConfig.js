import { buildInitialInnings, getFormatConfig } from "../services/matchHelpers.js";

const DEFAULT_TEAM_A = { name: "India", shortName: "IND" };
const DEFAULT_TEAM_B = { name: "Australia", shortName: "AUS" };

export const parseDemoMatchArgs = (args = []) => {
  if (!Array.isArray(args) || args.length > 7) {
    throw new Error("Usage: node seed/seedDemoMatch.js [matchId] [format] [maxOvers] [teamAName teamAShortName teamBName teamBShortName]");
  }

  const [matchIdArg, formatArg, maxOversArg, ...teamArgs] = args;
  const matchId = matchIdArg === undefined ? "demo" : matchIdArg.trim();
  if (!matchId) throw new Error("matchId must not be empty.");

  const format = (formatArg || "T20").toUpperCase();
  if (!["T20", "ODI", "TEST"].includes(format)) {
    throw new Error("Invalid format. Use T20, ODI, or TEST.");
  }

  let maxOvers = getFormatConfig(format).maxOvers;
  if (maxOversArg !== undefined) {
    if (maxOversArg === "null" && format === "TEST") {
      maxOvers = null;
    } else {
      const parsed = Number(maxOversArg);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error("maxOvers must be a positive integer (or null for TEST matches).");
      }
      maxOvers = parsed;
    }
  }

  if (teamArgs.length !== 0 && teamArgs.length !== 4) {
    throw new Error("Provide all four team arguments: teamAName teamAShortName teamBName teamBShortName.");
  }
  if (teamArgs.some((value) => !value.trim())) {
    throw new Error("Team names and short names must not be empty.");
  }

  const [teamAName, teamAShortName, teamBName, teamBShortName] = teamArgs;
  return {
    matchId,
    format,
    maxOvers,
    teamA: teamArgs.length
      ? { name: teamAName.trim(), shortName: teamAShortName.trim() }
      : DEFAULT_TEAM_A,
    teamB: teamArgs.length
      ? { name: teamBName.trim(), shortName: teamBShortName.trim() }
      : DEFAULT_TEAM_B,
  };
};

export const buildDemoMatchDocument = (config) => ({
  matchId: config.matchId,
  format: config.format,
  maxOvers: config.maxOvers,
  teamA: config.teamA,
  teamB: config.teamB,
  status: "live",
  currentInnings: 1,
  innings: buildInitialInnings({
    format: config.format,
    teamAName: config.teamA.name,
    teamBName: config.teamB.name,
  }),
  target: null,
  winner: null,
  result: null,
  runs: 0,
  wickets: 0,
  legalBalls: 0,
  lastSeq: 0,
  predictionVersion: 0,
});

export const createMatchIfNotExists = async (MatchModel, matchDocument) => {
  const existingMatch = await MatchModel.findOne({ matchId: matchDocument.matchId });
  if (existingMatch) return { created: false, match: existingMatch };
  return { created: true, match: await MatchModel.create(matchDocument) };
};
