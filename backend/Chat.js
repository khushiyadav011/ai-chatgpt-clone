const mongoose = require('mongoose');

// Ek message ka structure (user ya assistant)
const messageSchema = new mongoose.Schema(
    {
        role: { type: String, enum: ['user', 'assistant'], required: true },
        text: { type: String, default: '' },
        image: { type: String, default: '' }, // image as a data URL (optional)
        feedback: { type: String, enum: ['', 'like', 'dislike'], default: '' } // like or dislike on an AI answer
    },
    { _id: false }
);

// Ek chat ka structure (title + saare messages)
const chatSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, // owner of the chat
        title: { type: String, default: 'New Chat' },
        messages: [messageSchema]
    },
    { timestamps: true } // createdAt aur updatedAt apne aap lag jayenge
);

module.exports = mongoose.model('Chat', chatSchema);