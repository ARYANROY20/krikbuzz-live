import mongoose from 'mongoose';

const predictionSchema = new mongoose.Schema(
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

        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true
        },

        innings: {
            type: Number,
            required: true
        },

        over: {
            type: Number,
            required: true
        },

        bucket: {
            type: String,
            enum: ['0-5', '6-10', '11+'],
            required: true
        },

        predictedRuns: {
            type: Number,
            default: null
        },

        points: {
            type: Number,
            default: 0
        },

        isEvaluated: {
            type: Boolean,
            default: false
        }
    },
    {
        timestamps: true
    }
);

// One prediction per user per over per innings per match cycle.
predictionSchema.index(
    { matchId: 1, cycleId: 1, userId: 1, innings: 1, over: 1 },
    { unique: true }
);

const Prediction = mongoose.model('Prediction', predictionSchema);

export default Prediction;
