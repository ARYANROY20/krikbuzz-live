import mongoose from 'mongoose';

const ballSchema = new mongoose.Schema(
    {
        matchId: {
            type: String,
            required: true,
            index: true
        },

        cycleId: {
            type: Number,
            default: 1,
            min: 1
        },

        innings: {
            type: Number,
            required: true
        },

        seq: {
            type: Number,
            required: true
        },

        over: {
            type: Number,
            required: true
        },

        ball: {
            type: Number,
            required: true
        },

        batter: {
            type: String,
            required: true
        },

        bowler: {
            type: String,
            required: true
        },

        runs: {
            type: Number,
            default: 0
        },

        extras: {
            type: Number,
            default: 0
        },

        extraType: {
            type: String,
            enum: ['wide', 'no-ball', 'bye', 'leg-bye', null],
            default: null
        },

        totalRuns: {
            type: Number,
            default: 0
        },

        isWicket: {
            type: Boolean,
            default: false
        },

        wicketType: {
            type: String,
            default: null
        },

        commentary: {
            type: String,
            default: ''
        }
    },
    {
        timestamps: true
    }
);

// Sequence numbers are global to the externally visible match ID, including
// across cycles, so the existing replay API remains unambiguous.
ballSchema.index(
    { matchId: 1, seq: 1 },
    { unique: true }
);

const Ball = mongoose.model('Ball', ballSchema);

export default Ball;
