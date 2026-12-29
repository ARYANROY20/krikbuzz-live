
import mongoose from "mongoose";

const teamSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
    },
    shortName: {
      type: String,
      required: true,
    },
  },
  { _id: false },
);

const inningsSchema = new mongoose.Schema(
  {
    inningsNumber: {
      type: Number,
      required: true,
      min: 1,
    },

    battingTeam: {
      type: String,
      required: true,
    },

    bowlingTeam: {
      type: String,
      required: true,
    },

    runs: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Kept min-only so historical migrated matches (e.g. demo with 11 wickets)
    // remain readable/saveable; ballEngine strictly rejects deliveries at >= 10.
    wickets: {
      type: Number,
      default: 0,
      min: 0,
    },

    legalBalls: {
      type: Number,
      default: 0,
      min: 0,
    },

    target: {
      type: Number,
      default: null,
      min: 1,
    },

    status: {
      type: String,
      enum: ["upcoming", "live", "completed"],
      default: "upcoming",
    },

    completionReason: {
      type: String,
      enum: ["all_out", "overs_completed", "target_achieved", "declared", null],
      default: null,
    },
    summaryStatus: { type: String, enum: ["none", "generating", "completed"], default: "none" },
    summaryHighlights: { type: [String], default: [] },
    summaryClaimedAt: { type: Date, default: null },
  },
  { _id: false },
);

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
    },

    // Active run of this externally stable match ID. Balls keep a global seq
    // across cycles so existing replay clients can resume with `since` alone.
    cycleId: {
      type: Number,
      default: 1,
      min: 1,
    },

    cycleStartedAt: {
      type: Date,
      default: Date.now,
    },

    simulatorLeaseToken: {
      type: String,
      default: null,
    },

    simulatorLeaseUntil: {
      type: Date,
      default: null,
    },


    // Match format configuration.
    format: {
      type: String,
      enum: ["T20", "ODI", "TEST"],
      default: "T20",
    },

    maxOvers: {
      type: Number,
      default: function () {
        if (this.format === "ODI") return 50;
        if (this.format === "TEST") return null;
        return 20;
      },
      validate: {
        validator: function (value) {
          if (this.format === "TEST") {
            return value === null || (Number.isInteger(value) && value >= 1);
          }

          return Number.isInteger(value) && value >= 1;
        },
        message: "maxOvers must be a positive integer (or null for TEST matches)",
      },
    },

    teamA: {
      type: teamSchema,
      required: true,
    },

    teamB: {
      type: teamSchema,
      required: true,
    },

    status: {
      type: String,
      enum: ["upcoming", "live", "completed"],
      default: "upcoming",
    },

    currentInnings: {
      type: Number,
      default: 1,
    },

    // Per-innings scorecards. Top-level runs/wickets/legalBalls mirror the active
    // innings for backward compatibility with existing REST consumers.
    innings: {
      type: [inningsSchema],
      default: [],
    },

    target: {
      type: Number,
      default: null,
      min: 1,
    },

    winner: {
      type: String,
      default: null,
    },

    result: {
      type: String,
      default: null,
    },

    runs: {
      type: Number,
      default: 0,
    },

    wickets: {
      type: Number,
      default: 0,
    },

    legalBalls: {
      type: Number,
      default: 0,
    },

    lastSeq: {
      type: Number,
      default: 0,
    },

    predictionVersion: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  },
);

const Match = mongoose.model("Match", matchSchema);

export default Match;
