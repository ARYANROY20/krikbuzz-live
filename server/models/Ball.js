import mongoose from 'mongoose';

const ballSchema = new mongoose.Schema(
    {
        matchId: {
            type: String,
            required: true,
            index: true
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

// A delivery sequence must be unique within a match.
ballSchema.index(
    { matchId: 1, seq: 1 },
    { unique: true }
);

const Ball = mongoose.model('Ball', ballSchema);

export default Ball;
