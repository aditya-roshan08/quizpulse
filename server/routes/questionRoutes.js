// Question Routes: admin only CRUD (standalone routes for update/delete by qid)
const express = require('express');
const router = express.Router();
const questionController = require('../controllers/questionController');
const { verifyToken, isAdmin } = require('../middleware/authMiddleware');

// All question routes require admin
router.use(verifyToken, isAdmin);

// PUT /api/questions/:qid - update question
router.put('/:qid', questionController.updateQuestion);

// DELETE /api/questions/:qid - delete question
router.delete('/:qid', questionController.deleteQuestion);

module.exports = router;