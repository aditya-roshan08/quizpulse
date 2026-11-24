// Test Controller: handles test CRUD (admin) and listing (all users)
const pool = require('../config/db');

// POST /api/tests (admin only)
// Body: { title, subject, duration_min }
// Creates a new test, created_by = logged-in admin's user_id
exports.createTest = async (req, res) => {
    try {
        const { title, subject, duration_min } = req.body;

        // Validate input
        if (!title || !subject || !duration_min) {
            return res.status(400).json({ message: 'Title, subject, and duration_min are required' });
        }
        if (typeof duration_min !== 'number' || duration_min < 1) {
            return res.status(400).json({ message: 'duration_min must be a positive number' });
        }

        const createdBy = req.user.user_id; // from verifyToken middleware

        const [result] = await pool.query(
            'INSERT INTO tests (title, subject, duration_min, created_by) VALUES (?, ?, ?, ?)',
            [title, subject, duration_min, createdBy]
        );

        res.status(201).json({
            message: 'Test created',
            test: { test_id: result.insertId, title, subject, duration_min, created_by: createdBy }
        });
    } catch (err) {
        console.error('Create test error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// GET /api/tests (any logged-in user)
// Returns list of tests with question count (no questions, no correct_option)
exports.listTests = async (req, res) => {
    try {
        const [tests] = await pool.query(
            `SELECT t.test_id, t.title, t.subject, t.duration_min, t.created_at,
                    COUNT(q.q_id) as question_count
             FROM tests t
             LEFT JOIN questions q ON q.test_id = t.test_id
             GROUP BY t.test_id
             ORDER BY t.created_at DESC`
        );
        res.json({ tests });
    } catch (err) {
        console.error('List tests error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// GET /api/tests/:id (admin only)
// Returns test details WITH questions (but NO correct_option for students;
// however this is admin-only so we CAN include correct_option here for admin)
exports.getTestById = async (req, res) => {
    try {
        const { id } = req.params;

        // Get test
        const [tests] = await pool.query(
            'SELECT test_id, title, subject, duration_min, created_by, created_at FROM tests WHERE test_id = ?',
            [id]
        );
        if (tests.length === 0) {
            return res.status(404).json({ message: 'Test not found' });
        }

        // Get questions for this test (admin sees correct_option)
        const [questions] = await pool.query(
            'SELECT q_id, question_text, opt_a, opt_b, opt_c, opt_d, correct_option, marks FROM questions WHERE test_id = ? ORDER BY q_id',
            [id]
        );

        res.json({ test: tests[0], questions });
    } catch (err) {
        console.error('Get test error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// PUT /api/tests/:id (admin only)
// Body: { title, subject, duration_min } - all optional, update only provided fields
exports.updateTest = async (req, res) => {
    try {
        const { id } = req.params;
        const { title, subject, duration_min } = req.body;

        // Build dynamic update query
        const updates = [];
        const params = [];

        if (title !== undefined) {
            updates.push('title = ?');
            params.push(title);
        }
        if (subject !== undefined) {
            updates.push('subject = ?');
            params.push(subject);
        }
        if (duration_min !== undefined) {
            if (typeof duration_min !== 'number' || duration_min < 1) {
                return res.status(400).json({ message: 'duration_min must be a positive number' });
            }
            updates.push('duration_min = ?');
            params.push(duration_min);
        }

        if (updates.length === 0) {
            return res.status(400).json({ message: 'No fields to update' });
        }

        params.push(id); // for WHERE clause

        const [result] = await pool.query(
            `UPDATE tests SET ${updates.join(', ')} WHERE test_id = ?`,
            params
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Test not found' });
        }

        res.json({ message: 'Test updated' });
    } catch (err) {
        console.error('Update test error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// DELETE /api/tests/:id (admin only)
// CASCADE will delete related questions, attempts, answers automatically
exports.deleteTest = async (req, res) => {
    try {
        const { id } = req.params;

        const [result] = await pool.query('DELETE FROM tests WHERE test_id = ?', [id]);

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Test not found' });
        }

        res.json({ message: 'Test deleted' });
    } catch (err) {
        console.error('Delete test error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};