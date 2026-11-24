// QuizPulse Server Entry Point
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const testRoutes = require('./routes/testRoutes');
const questionRoutes = require('./routes/questionRoutes');
const attemptRoutes = require('./routes/attemptRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
});

// Auth routes: /api/auth/register, /api/auth/login, /api/auth/me
app.use('/api/auth', authRoutes);

// Test routes: /api/tests (GET, POST), /api/tests/:id (GET, PUT, DELETE)
// Question nested route: /api/tests/:id/questions (POST)
app.use('/api/tests', testRoutes);

// Question standalone routes: /api/questions/:qid (PUT, DELETE)
app.use('/api/questions', questionRoutes);

// Attempt routes: /api/attempts/start (POST)
app.use('/api/attempts', attemptRoutes);

// Start server
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});