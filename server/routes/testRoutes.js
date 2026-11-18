// Test Routes: admin CRUD + public listing
const express = require('express');
const router = express.Router({ mergeParams: true });
const testController = require('../controllers/testController');
const questionController = require('../controllers/questionController');
const { verifyToken, isAdmin } = require('../middleware/authMiddleware');

// GET /api/tests - any logged-in user can list tests
router.get('/', verifyToken, testController.listTests);

// POST /api/tests - admin only: create test
router.post('/', verifyToken, isAdmin, testController.createTest);

// GET /api/tests/:id - admin only: get test with questions (includes correct_option)
router.get('/:id', verifyToken, isAdmin, testController.getTestById);

// PUT /api/tests/:id - admin only: update test
router.put('/:id', verifyToken, isAdmin, testController.updateTest);

// DELETE /api/tests/:id - admin only: delete test
router.delete('/:id', verifyToken, isAdmin, testController.deleteTest);

// POST /api/tests/:id/questions - admin only: add question to test
router.post('/:id/questions', verifyToken, isAdmin, questionController.addQuestion);

module.exports = router;