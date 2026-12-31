import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import MatchCycle from "../models/MatchCycle.js";
import { generateGeminiText } from "./geminiService.js";
import { commentaryGeminiQuota } from "./commentaryGeminiQuota.js";

const LEASE_MS = 30_000;

const fallbackHighlights = (innings, balls) => {
  const batters = new Map();
  const bowlers = new Map();
  for (const ball of balls) {
    batters.set(ball.batter, (batters.get(ball.batter) ?? 0) + (ball.runs ?? 0));
    bowlers.set(ball.bowler, (bowlers.get(ball.bowler) ?? 0) + (ball.isWicket ? 1 : 0));
  }
  const topBatter = [...batters].sort((a, b) => b[1] - a[1])[0];
  const topBowler = [...bowlers].sort((a, b) => b[1] - a[1])[0];
  return [
    `${innings.battingTeam} finished on ${innings.runs} runs for ${innings.wickets} wickets in ${Math.floor(innings.legalBalls / 6)}.${innings.legalBalls % 6} overs.`,
    topBatter ? `${topBatter[0]} top-scored with ${topBatter[1]} batter runs.` : "No batter runs were recorded in the stored deliveries.",
    topBowler && topBowler[1] > 0 ? `${topBowler[0]} took ${topBowler[1]} recorded wicket${topBowler[1] === 1 ? "" : "s"}.` : "No credited wicket was recorded in the stored deliveries.",
  ];
};

export const parseThreeHighlights = (value) => {
  if (typeof value !== "string") return null;
  const lines = value.split(/\r?\n/).map((line) => line.trim().replace(/^(?:[-*•]|\d+[.)])\s*/, "")).filter(Boolean);
  if (lines.length !== 3 || lines.some((line) => line.length > 220)) return null;
  return lines;
};

export const generateAndSaveInningsSummary = async (
  matchId,
  cycleId,
  inningsNumber,
  { MatchModel = Match, MatchCycleModel = MatchCycle, BallModel = Ball, generateText = generateGeminiText, quota, now = () => new Date() } = {},
) => {
  const currentTime = now();
  const staleBefore = new Date(currentTime.getTime() - LEASE_MS);
  const claimFilter = {
    matchId,
    cycleId,
    innings: { $elemMatch: { inningsNumber, status: "completed", summaryStatus: { $ne: "completed" }, $or: [ { summaryStatus: { $ne: "generating" } }, { summaryClaimedAt: { $lte: staleBefore } }, { summaryClaimedAt: null } ] } },
  };
  const claimUpdate = { $set: { "innings.$.summaryStatus": "generating", "innings.$.summaryClaimedAt": currentTime } };
  const claimOptions = { returnDocument: "after" };
  let claimed = await MatchModel.findOneAndUpdate(claimFilter, claimUpdate, claimOptions).lean();
  let claimedFromCycle = false;
  if (!claimed) {
    claimed = await MatchCycleModel.findOneAndUpdate(claimFilter, claimUpdate, claimOptions).lean();
    claimedFromCycle = Boolean(claimed);
  }
  if (!claimed) return false;
  const innings = claimed.innings.find((item) => item.inningsNumber === inningsNumber);
  const balls = await BallModel.find({ matchId, cycleId, innings: inningsNumber }).sort({ seq: 1 }).select("batter bowler runs extras totalRuns isWicket wicketType").lean();
  const context = { innings, deliveries: balls };
  let highlights;
  try {
    const request = {
      systemInstruction: "Write exactly three concise highlights from the supplied stored innings and delivery data. Do not add headings or invent facts. Return one highlight per line.",
      contents: JSON.stringify(context),
      timeoutMs: 12_000,
    };
    // Production's shared Gemini client always reserves from Mongo. Injected
    // generators remain isolated unless a test supplies its quota explicitly.
    const activeQuota = quota ?? (generateText === generateGeminiText ? commentaryGeminiQuota : null);
    const output = activeQuota
      ? await activeQuota.generate(generateText, request)
      : await generateText(request);
    highlights = parseThreeHighlights(output);
  } catch {
    highlights = null;
  }
  const generatedByAI = Boolean(highlights);
  highlights ??= fallbackHighlights(innings, balls);
  const targetModel = claimedFromCycle ? MatchCycleModel : MatchModel;
  const updated = await targetModel.updateOne(
    { matchId, cycleId, innings: { $elemMatch: { inningsNumber, status: "completed", summaryStatus: "generating" } } },
    { $set: { "innings.$.summaryStatus": "completed", "innings.$.summaryHighlights": highlights, "innings.$.summaryClaimedAt": null } },
  );
  if (updated?.matchedCount === 0 && !claimedFromCycle) {
    await MatchCycleModel.updateOne(
      { matchId, cycleId, innings: { $elemMatch: { inningsNumber, status: "completed", summaryStatus: "generating" } } },
      { $set: { "innings.$.summaryStatus": "completed", "innings.$.summaryHighlights": highlights, "innings.$.summaryClaimedAt": null } },
    );
  }
  return { highlights, generatedByAI };
};

export const recoverPendingInningsSummaries = async (matchId, options = {}) => {
  const MatchModel = options.MatchModel ?? Match;
  const MatchCycleModel = options.MatchCycleModel ?? MatchCycle;
  const match = await MatchModel.findOne({ matchId }).lean();
  if (!match) return [];
  const cycles = await MatchCycleModel.find({ matchId, innings: { $elemMatch: { status: "completed", summaryStatus: { $ne: "completed" } } } }).lean();
  const incomplete = [
    ...cycles.flatMap((cycle) => (cycle.innings ?? []).filter((innings) => innings.status === "completed" && innings.summaryStatus !== "completed").map((innings) => ({ ...innings, cycleId: cycle.cycleId }))),
    ...(match.innings ?? []).filter((innings) => innings.status === "completed" && innings.summaryStatus !== "completed").map((innings) => ({ ...innings, cycleId: match.cycleId ?? 1 })),
  ];
  const results = [];
  for (const innings of incomplete) {
    results.push(await generateAndSaveInningsSummary(matchId, innings.cycleId, innings.inningsNumber, options));
  }
  return results;
};
