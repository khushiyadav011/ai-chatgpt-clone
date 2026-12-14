require('dotenv').config();

const express = require('express');
const cors = require('cors');
const { GoogleGenAI } = require('@google/genai');
const mongoose = require('mongoose'); // MongoDB library
const Chat = require('./Chat'); // Chat model

const User = require('./User'); // User model
const bcrypt = require('bcryptjs'); // password hashing
const jwt = require('jsonwebtoken'); // login token

const app = express();

app.use(cors());
app.use(express.json({ limit: '10mb' }));

const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY
});

// Model ka naam .env se bhi badal sakte ho (GEMINI_MODEL=...), warna ye default chalega
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

// AI ko batane ke liye ki kaise behave karna hai
const SYSTEM_PROMPT =
    'You are a helpful, friendly AI assistant like ChatGPT. ' +
    'Reply in the same language as the user. Use Markdown for formatting, ' +
    'and put code inside fenced code blocks with the language name.';

// History + naya question ko Gemini ke format me badalne wala function
// Convert history + new question (+ optional image) to the Gemini format
// image looks like: { mimeType: 'image/jpeg', data: '<base64 string>' }
function buildContents(history, question, image) {
    const parts = [{ text: question }];

    // Attach the image to the new question only
    if (image && image.data && image.mimeType) {
        parts.push({
            inlineData: { mimeType: image.mimeType, data: image.data }
        });
    }

    return [
        ...history
            .filter(msg =>
                ['user', 'assistant'].includes(msg.role) &&
                typeof msg.text === 'string' &&
                msg.text.trim() !== ''
            )
            .map(msg => ({
                role: msg.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: msg.text }]
            })),
        {
            role: 'user',
            parts
        }
    ];
}

app.get('/', (req, res) => {
    res.send('ChatGPT Clone Backend is Running!');
});

// ---------- Normal (non-streaming) route ----------
app.post('/ask', async (req, res) => {
    try {
        const { question, history = [] } = req.body;

        if (!question || !question.trim()) {
            return res.status(400).json({ error: 'Question is required' });
        }

        const response = await ai.models.generateContent({
            model: MODEL,
            contents: buildContents(history, question),
            config: { systemInstruction: SYSTEM_PROMPT }
        });

        res.json({ answer: response.text });
    } catch (error) {
        console.error('Gemini API Error:', error.message);
        res.status(500).json({ error: 'Failed to generate AI response' });
    }
});

// ---------- Streaming route (frontend yahi use karta hai) ----------
app.post('/ask-stream', async (req, res) => {
    const { question, history = [], image } = req.body;

    if (!question || !question.trim()) {
        return res.status(400).json({ error: 'Question is required' });
    }

    // Agar user Stop daba de ya tab band kar de to generation rok denge
    let clientClosed = false;
    res.on('close', () => {
        clientClosed = true;
    });

    try {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');

        const stream = await ai.models.generateContentStream({
            model: MODEL,
            contents: buildContents(history, question, image),
            config: { systemInstruction: SYSTEM_PROMPT }
        });

        for await (const chunk of stream) {
            if (clientClosed) break;
            if (chunk.text) res.write(chunk.text);
        }

        res.end();
    } catch (error) {
        console.error('Gemini API Error:', error.message);

        if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to generate AI response' });
        } else {
            res.write('\n\n⚠️ Failed to generate AI response');
            res.end();
        }
    }
});

// ---------- Auth routes (signup and login) ----------

// Create a login token that is valid for 7 days
function createToken(user) {
    return jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

// Signup: create a new user
app.post('/signup', async (req, res) => {
    try {
        const { name, email, password } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({ error: 'Name, email and password are required' });
        }

        if (password.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters' });
        }

        const existing = await User.findOne({ email: email.toLowerCase() });
        if (existing) {
            return res.status(400).json({ error: 'This email is already registered' });
        }

        // Hash the password before saving
        const hashed = await bcrypt.hash(password, 10);
        const user = await User.create({ name, email, password: hashed });

        res.json({
            token: createToken(user),
            user: { id: user._id, name: user.name, email: user.email }
        });
    } catch (error) {
        console.error('Signup error:', error.message);
        res.status(500).json({ error: 'Signup failed' });
    }
});

// Login: check email and password
app.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }

        const user = await User.findOne({ email: email.toLowerCase() });
        const ok = user && (await bcrypt.compare(password, user.password));

        if (!ok) {
            return res.status(400).json({ error: 'Wrong email or password' });
        }

        res.json({
            token: createToken(user),
            user: { id: user._id, name: user.name, email: user.email }
        });
    } catch (error) {
        console.error('Login error:', error.message);
        res.status(500).json({ error: 'Login failed' });
    }
});
// ---------- Auth middleware ----------
// Checks the login token and finds out which user is sending the request
function auth(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;

    if (!token) {
        return res.status(401).json({ error: 'Please login first' });
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.userId = decoded.id; // available in every route below
        next();
    } catch {
        res.status(401).json({ error: 'Session expired, please login again' });
    }
}

// ---------- Chat routes (database, only for the logged-in user) ----------

// Get all chats of this user (newest first)
app.get('/chats', auth, async (req, res) => {
    try {
        const chats = await Chat.find({ user: req.userId }).sort({ updatedAt: -1 });
        res.json(chats);
    } catch (error) {
        res.status(500).json({ error: 'Failed to load chats' });
    }
});

// Create a new chat for this user
app.post('/chats', auth, async (req, res) => {
    try {
        const { title, messages = [] } = req.body;
        const chat = await Chat.create({ user: req.userId, title, messages });
        res.json(chat);
    } catch (error) {
        res.status(500).json({ error: 'Failed to create chat' });
    }
});

// Update a chat (rename or replace messages), only if it belongs to this user
app.put('/chats/:id', auth, async (req, res) => {
    try {
        const { title, messages } = req.body;
        const update = {};
        if (title !== undefined) update.title = title;
        if (messages !== undefined) update.messages = messages;

        const chat = await Chat.findOneAndUpdate(
            { _id: req.params.id, user: req.userId },
            update,
            { new: true }
        );
        res.json(chat);
    } catch (error) {
        res.status(500).json({ error: 'Failed to update chat' });
    }
});

// Delete one chat of this user
app.delete('/chats/:id', auth, async (req, res) => {
    try {
        await Chat.findOneAndDelete({ _id: req.params.id, user: req.userId });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete chat' });
    }
});

// Delete all chats of this user
app.delete('/chats', auth, async (req, res) => {
    try {
        await Chat.deleteMany({ user: req.userId });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete chats' });
    }
});


// ---------- Smart chat title ----------
// Asks the AI for a short title (max 5 words) based on the first question and answer
app.post('/generate-title', auth, async (req, res) => {
    try {
        const { question, answer = '' } = req.body;

        if (!question || !question.trim()) {
            return res.status(400).json({ error: 'Question is required' });
        }

        const prompt =
            'Create a short chat title (maximum 5 words) for this conversation. ' +
            'Reply with only the title. No quotes and no punctuation at the end.\n\n' +
            `User: ${question.slice(0, 500)}\n\n` +
            `Assistant: ${answer.slice(0, 500)}`;

        const response = await ai.models.generateContent({
            model: MODEL,
            contents: [{ role: 'user', parts: [{ text: prompt }] }]
        });

        // Clean the title: remove quotes, stars, hashes and new lines
        const title = (response.text || '')
            .replace(/["*#\n]/g, '')
            .trim()
            .slice(0, 50);

        res.json({ title: title || question.slice(0, 40) });
    } catch (error) {
        console.error('Title error:', error.message);
        res.status(500).json({ error: 'Failed to generate title' });
    }
});

// ---------- Voice to text ----------
// Receives a recorded audio clip and returns the spoken words as text.
// Works with Hindi, English, and both mixed in the same sentence.
app.post('/transcribe', auth, async (req, res) => {
    try {
        const { audio } = req.body; // { mimeType: 'audio/webm', data: '<base64>' }

        if (!audio || !audio.data || !audio.mimeType) {
            return res.status(400).json({ error: 'Audio is required' });
        }

        const prompt =
            'Transcribe this audio exactly as spoken. ' +
            'The speaker may use Hindi, English, or a mix of both. ' +
            'Write everything in Roman letters (Hinglish for Hindi words). ' +
            'Reply with only the transcription. If there is no speech, reply with an empty text.';

        const response = await ai.models.generateContent({
            model: MODEL,
            contents: [
                {
                    role: 'user',
                    parts: [
                        { text: prompt },
                        { inlineData: { mimeType: audio.mimeType, data: audio.data } }
                    ]
                }
            ]
        });

        res.json({ text: (response.text || '').trim() });
    } catch (error) {
        console.error('Transcribe error:', error.message);
        res.status(500).json({ error: 'Failed to convert voice to text' });
    }
});
// Connect to local MongoDB (database name: chatgpt-clone, it is created automatically)
mongoose
    .connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/chatgpt-clone')
    .then(() => console.log('MongoDB connected'))
    .catch(err => console.error('MongoDB connection error:', err.message));

const PORT = 5000;

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});