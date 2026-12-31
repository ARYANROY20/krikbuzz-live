import mongoose from "mongoose";

const commentaryGeminiUsageSchema = new mongoose.Schema(
  {
    scope: { type: String, required: true, unique: true, default: "commentary" },
    dayKey: { type: String, default: null },
    dailyCount: { type: Number, default: 0, min: 0 },
    minuteStartMs: { type: Number, default: null },
    minuteCount: { type: Number, default: 0, min: 0 },
    pausedUntil: { type: Date, default: null },
  },
  { timestamps: true },
);

export default mongoose.model("CommentaryGeminiUsage", commentaryGeminiUsageSchema);
