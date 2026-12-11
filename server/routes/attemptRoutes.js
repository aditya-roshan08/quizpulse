// Attempt Routes: student test attempts
const express = require('express');
const router = express.Router();
const attemptController = require('../controllers/attemptController');
const { verifyToken } = require('../middleware/authMiddleware');

// All attempt routes require authentication (student or admin)
router.use(verifyToken);

// POST /api/attempts/start - start or resume a test attempt
router.post('/start', attemptController.startAttempt);

// GET /api/attempts/my - get student's finished attempts (MUST be before /:attemptId)
router.get('/my', attemptController.getMyAttempts);

// GET /api/attempts/:attemptId - get attempt details with saved answers (must own the attempt)
router.get('/:attemptId', attemptController.getAttempt);

// PUT /api/attempts/:attemptId/answer - save/update answer for a question (student only)
router.put('/:attemptId/answer', attemptController.saveAnswer);

// POST /api/attempts/:attemptId/submit - submit test and get score (student only)
router.post('/:attemptId/submit', attemptController.submitAttempt);

// GET /api/attempts/:attemptId/result - get result for finished attempt (student only)
router.get('/:attemptId/result', attemptController.getResult);

// POST /api/attempts/:attemptId/events - record focus events (student only)
router.post('/:attemptId/events', attemptController.recordEvent);

// GET /api/attempts/:attemptId/events - get events for an attempt (student only)
router.get('/:attemptId/events', attemptController.getEvents);

module.exports = router;