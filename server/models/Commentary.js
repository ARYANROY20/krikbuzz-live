import mongoose from "mongoose";

const commentarySchema = new mongoose.Schema({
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
  text: {
    type: String,
    required: true,
    trim: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    immutable: true,
  },
});

commentarySchema.index(
  { matchId: 1, cycleId: 1, seq: 1 },
  { unique: true },
);

export default mongoose.model("Commentary", commentarySchema);
