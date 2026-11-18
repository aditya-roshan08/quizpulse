// Auth Routes: register, login, and protected /me
const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { verifyToken } = require('../middleware/authMiddleware');

// POST /api/auth/register
router.post('/register', authController.register);

// POST /api/auth/login
router.post('/login', authController.login);

// GET /api/auth/me - protected route (requires valid JWT)
router.get('/me', verifyToken, authController.getMe);

module.exports = router;