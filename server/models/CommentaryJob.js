import mongoose from "mongoose";

const deliverySnapshotSchema = new mongoose.Schema(
  {
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    ball: { type: Number, required: true },
    batter: { type: String, required: true },
    bowler: { type: String, required: true },
    runs: { type: Number, default: 0 },
    extras: { type: Number, default: 0 },
    extraType: {
      type: String,
      enum: ["wide", "no-ball", "bye", "leg-bye", null],
      default: null,
    },
    totalRuns: { type: Number, default: 0 },
    isWicket: { type: Boolean, default: false },
    wicketType: { type: String, default: null },
  },
  { _id: false },
);

const diagnosticSchema = new mongoose.Schema(
  {
    category: { type: String, default: null },
    status: { type: Number, default: null },
    requestId: { type: String, default: null },
  },
  { _id: false },
);

const commentaryJobSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
    },
    cycleId: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    seq: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    delivery: {
      type: deliverySnapshotSchema,
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "processing", "completed", "failed"],
      default: "pending",
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxAttempts: {
      type: Number,
      default: 3,
      min: 1,
    },
    nextRetryAt: {
      type: Date,
      default: Date.now,
    },
    leaseUntil: {
      type: Date,
      default: null,
    },
    workerId: {
      type: String,
      default: null,
    },
    lastError: {
      type: diagnosticSchema,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

commentaryJobSchema.index(
  { matchId: 1, cycleId: 1, seq: 1 },
  { unique: true },
);

commentaryJobSchema.index({ status: 1, nextRetryAt: 1, createdAt: 1 });
commentaryJobSchema.index({ matchId: 1, cycleId: 1, status: 1 });

export default mongoose.model("CommentaryJob", commentaryJobSchema);
