import mongoose from 'mongoose';

const chatSchema = new mongoose.Schema(
    {
        matchId: {
            type: String,
            required: true,
            index: true
        },

        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true
        },

        userName: {
            type: String,
            required: true
        },

        text: {
            type: String,
            required: true,
            trim: true,
            maxlength: 500
        },

        isModerated: {
            type: Boolean,
            default: true
        }
    },
    {
        timestamps: true
    }
);

const Chat = mongoose.model('Chat', chatSchema);

export default Chat;
