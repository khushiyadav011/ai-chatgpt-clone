const mongoose = require('mongoose');

// One user (name, email and hashed password)
const userSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        email: {
            type: String,
            required: true,
            unique: true,     // no two users can have the same email
            lowercase: true,
            trim: true
        },
        password: { type: String, required: true } // stored as a hash, never plain text
    },
    { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);