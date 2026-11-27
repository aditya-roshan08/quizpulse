// Attempt Routes: student test attempts
const express = require('express');
const router = express.Router();
const attemptController = require('../controllers/attemptController');
const { verifyToken } = require('../middleware/authMiddleware');

// All attempt routes require authentication (student or admin)
router.use(verifyToken);

// POST /api/attempts/start - start or resume a test attempt
router.post('/start', attemptController.startAttempt);

// GET /api/attempts/:attemptId - get attempt details with saved answers (must own the attempt)
router.get('/:attemptId', attemptController.getAttempt);

// PUT /api/attempts/:attemptId/answer - save/update answer for a question (student only)
router.put('/:attemptId/answer', attemptController.saveAnswer);

module.exports = router;