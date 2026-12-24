import mongoose from "mongoose";

const matchCycleSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    cycleId: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ["completed"], default: "completed" },
    winner: { type: String, default: null },
    result: { type: String, default: null },
    innings: { type: [mongoose.Schema.Types.Mixed], default: [] },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, required: true },
    finalSeq: { type: Number, required: true, min: 0 },
  },
  { timestamps: true },
);

matchCycleSchema.index({ matchId: 1, cycleId: 1 }, { unique: true });

export default mongoose.model("MatchCycle", matchCycleSchema);
