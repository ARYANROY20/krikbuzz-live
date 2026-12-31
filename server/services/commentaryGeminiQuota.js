import CommentaryGeminiUsage from "../models/CommentaryGeminiUsage.js";

const SCOPE = "commentary";
const DEFAULT_MAX_RPM = 8;
const DEFAULT_MAX_PER_DAY = 350;
const RATE_LIMIT_PAUSE_MS = 60_000;
const MINUTE_MS = 60_000;
const losAngelesDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const positiveLimit = (value, fallback) => {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
};

const dayKeyAt = (date) => {
  const parts = Object.fromEntries(losAngelesDate.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const duplicateKey = (error) => error?.code === 11000;
const providerStatus = (error) => error?.status ?? error?.statusCode;

export class CommentaryGeminiQuotaExceededError extends Error {
  constructor(reason) {
    super("Commentary Gemini quota is temporarily exhausted");
    this.name = "CommentaryGeminiQuotaExceededError";
    this.category = "commentary_quota_exhausted";
    this.reason = reason;
  }
}

export const createCommentaryGeminiQuota = ({
  usageModel = CommentaryGeminiUsage,
  env = process.env,
  now = () => new Date(),
} = {}) => {
  let indexReady;
  const limits = () => ({
    maxRpm: positiveLimit(env.COMMENTARY_MAX_RPM, DEFAULT_MAX_RPM),
    maxPerDay: positiveLimit(env.COMMENTARY_MAX_PER_DAY, DEFAULT_MAX_PER_DAY),
  });

  const ensureUsageDocument = async () => {
    if (typeof usageModel.init === "function") {
      indexReady ??= usageModel.init();
      await indexReady;
    }
    try {
      await usageModel.findOneAndUpdate(
        { scope: SCOPE },
        { $setOnInsert: { scope: SCOPE, dailyCount: 0, minuteCount: 0 } },
        { upsert: true, returnDocument: "after" },
      );
    } catch (error) {
      // Another app instance can win the first insert. The unique scope key
      // leaves the one shared document ready for the atomic reservation below.
      if (!duplicateKey(error)) throw error;
    }
  };

  const reserve = async () => {
    const currentTime = now();
    const { maxRpm, maxPerDay } = limits();
    const dayKey = dayKeyAt(currentTime);
    const minuteStartMs = Math.floor(currentTime.getTime() / MINUTE_MS) * MINUTE_MS;

    if (maxPerDay === 0) throw new CommentaryGeminiQuotaExceededError("daily_limit");
    if (maxRpm === 0) throw new CommentaryGeminiQuotaExceededError("minute_limit");

    await ensureUsageDocument();
    const reserved = await usageModel.findOneAndUpdate(
      {
        scope: SCOPE,
        $and: [
          { $or: [{ pausedUntil: { $exists: false } }, { pausedUntil: null }, { pausedUntil: { $lte: currentTime } }] },
          { $or: [{ dayKey: { $ne: dayKey } }, { dailyCount: { $lt: maxPerDay } }] },
          { $or: [{ minuteStartMs: { $ne: minuteStartMs } }, { minuteCount: { $lt: maxRpm } }] },
        ],
      },
      [
        {
          $set: {
            dayKey: { $literal: dayKey },
            dailyCount: {
              $cond: [
                { $eq: ["$dayKey", { $literal: dayKey }] },
                { $add: [{ $ifNull: ["$dailyCount", 0] }, 1] },
                1,
              ],
            },
            minuteStartMs: { $literal: minuteStartMs },
            minuteCount: {
              $cond: [
                { $eq: ["$minuteStartMs", { $literal: minuteStartMs }] },
                { $add: [{ $ifNull: ["$minuteCount", 0] }, 1] },
                1,
              ],
            },
          },
        },
      ],
      { returnDocument: "after" },
    );

    if (reserved) return true;

    const usage = await usageModel.findOne({ scope: SCOPE }).lean();
    if (usage?.pausedUntil && usage.pausedUntil > currentTime) {
      throw new CommentaryGeminiQuotaExceededError("provider_cooldown");
    }
    if (usage?.dayKey === dayKey && usage.dailyCount >= maxPerDay) {
      throw new CommentaryGeminiQuotaExceededError("daily_limit");
    }
    throw new CommentaryGeminiQuotaExceededError("minute_limit");
  };

  const pauseAfterRateLimit = async () => {
    const pausedUntil = new Date(now().getTime() + RATE_LIMIT_PAUSE_MS);
    await usageModel.updateOne(
      { scope: SCOPE },
      { $max: { pausedUntil } },
    );
  };

  const generate = async (generateText, request) => {
    if (typeof generateText !== "function") throw new TypeError("generateText must be a function");
    await reserve();
    try {
      return await generateText(request);
    } catch (error) {
      if (providerStatus(error) === 429) await pauseAfterRateLimit();
      throw error;
    }
  };

  return { generate, reserve, pauseAfterRateLimit, limits };
};

export const commentaryGeminiQuota = createCommentaryGeminiQuota();
