// Test Controller: handles test CRUD (admin) and listing (all users)
const pool = require('../config/db');

// POST /api/tests (admin only)
// Body: { title, subject, duration_min, leave_limit?, idle_timeout_seconds? }
// Creates a new test, created_by = logged-in admin's user_id
exports.createTest = async (req, res) => {
    try {
        const { title, subject, duration_min, leave_limit, idle_timeout_seconds } = req.body;

        // Validate input
        if (!title || !subject || !duration_min) {
            return res.status(400).json({ message: 'Title, subject, and duration_min are required' });
        }
        if (typeof duration_min !== 'number' || duration_min < 1) {
            return res.status(400).json({ message: 'duration_min must be a positive number' });
        }
        // Validate leave_limit: integer 0-10
        if (leave_limit !== undefined) {
            if (!Number.isInteger(leave_limit) || leave_limit < 0 || leave_limit > 10) {
                return res.status(400).json({ message: 'leave_limit must be an integer between 0 and 10' });
            }
        }
        // Validate idle_timeout_seconds: 0 or integer 30-900
        if (idle_timeout_seconds !== undefined) {
            if (!Number.isInteger(idle_timeout_seconds) || (idle_timeout_seconds !== 0 && (idle_timeout_seconds < 30 || idle_timeout_seconds > 900))) {
                return res.status(400).json({ message: 'idle_timeout_seconds must be 0 or an integer between 30 and 900' });
            }
        }

        const createdBy = req.user.user_id; // from verifyToken middleware

        const [result] = await pool.query(
            'INSERT INTO tests (title, subject, duration_min, created_by, leave_limit, idle_timeout_seconds) VALUES (?, ?, ?, ?, ?, ?)',
            [title, subject, duration_min, createdBy, leave_limit ?? 1, idle_timeout_seconds ?? 120]
        );

        // Fetch the created test with new fields
        const [test] = await pool.query(
            'SELECT test_id, title, subject, duration_min, created_by, leave_limit, idle_timeout_seconds FROM tests WHERE test_id = ?',
            [result.insertId]
        );

        res.status(201).json({
            message: 'Test created',
            test: test[0]
        });
    } catch (err) {
        console.error('Create test error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// GET /api/tests (any logged-in user)
// Returns list of tests with question count, exam rules, and active_attempt_id (no questions, no correct_option)
exports.listTests = async (req, res) => {
    try {
        const userId = req.user.user_id;
        const [tests] = await pool.query(
            `SELECT t.test_id, t.title, t.subject, t.duration_min, t.created_at,
                    t.leave_limit, t.idle_timeout_seconds,
                    COUNT(q.q_id) as question_count,
                    (
                        SELECT a.attempt_id
                        FROM attempts a
                        WHERE a.user_id = ? AND a.test_id = t.test_id AND a.end_time IS NULL
                          AND TIMESTAMPDIFF(SECOND, NOW(), DATE_ADD(a.start_time, INTERVAL t.duration_min MINUTE)) > 0
                        ORDER BY a.start_time DESC
                        LIMIT 1
                    ) as active_attempt_id
             FROM tests t
             LEFT JOIN questions q ON q.test_id = t.test_id
             GROUP BY t.test_id
             ORDER BY t.created_at DESC`,
            [userId]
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

        // Get test - include leave_limit and idle_timeout_seconds for admin rules UI
        const [tests] = await pool.query(
            'SELECT test_id, title, subject, duration_min, created_by, created_at, leave_limit, idle_timeout_seconds FROM tests WHERE test_id = ?',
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
// Body: { title, subject, duration_min, leave_limit?, idle_timeout_seconds? } - all optional, update only provided fields
exports.updateTest = async (req, res) => {
    try {
        const { id } = req.params;
        const { title, subject, duration_min, leave_limit, idle_timeout_seconds } = req.body;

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
        // Validate leave_limit: integer 0-10
        if (leave_limit !== undefined) {
            if (!Number.isInteger(leave_limit) || leave_limit < 0 || leave_limit > 10) {
                return res.status(400).json({ message: 'leave_limit must be an integer between 0 and 10' });
            }
            updates.push('leave_limit = ?');
            params.push(leave_limit);
        }
        // Validate idle_timeout_seconds: 0 or integer 30-900
        if (idle_timeout_seconds !== undefined) {
            if (!Number.isInteger(idle_timeout_seconds) || (idle_timeout_seconds !== 0 && (idle_timeout_seconds < 30 || idle_timeout_seconds > 900))) {
                return res.status(400).json({ message: 'idle_timeout_seconds must be 0 or an integer between 30 and 900' });
            }
            updates.push('idle_timeout_seconds = ?');
            params.push(idle_timeout_seconds);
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

        // Fetch updated test to return new fields
        const [test] = await pool.query(
            'SELECT test_id, title, subject, duration_min, created_by, leave_limit, idle_timeout_seconds FROM tests WHERE test_id = ?',
            [id]
        );

        res.json({ message: 'Test updated', test: test[0] });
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

// GET /api/tests/:testId/instructions (any logged-in user)
// Returns test metadata including leave_limit, idle_timeout_seconds, active_attempt_id,
// question_count, total_marks. Does NOT return questions/options/correct_option.
exports.getInstructions = async (req, res) => {
    try {
        const { testId } = req.params;
        const userId = req.user.user_id;

        // Get test with question count and total marks
        const [tests] = await pool.query(
            `SELECT
                t.test_id, t.title, t.subject, t.duration_min,
                t.leave_limit, t.idle_timeout_seconds,
                COUNT(q.q_id) as question_count,
                COALESCE(SUM(q.marks), 0) as total_marks
             FROM tests t
             LEFT JOIN questions q ON q.test_id = t.test_id
             WHERE t.test_id = ?
             GROUP BY t.test_id`,
            [testId]
        );

        if (tests.length === 0) {
            return res.status(404).json({ message: 'Test not found' });
        }

        const test = tests[0];

        // Check if test has questions
        if (test.question_count === 0) {
            return res.status(404).json({ message: 'Test has no questions' });
        }

        // Find active (unfinished) attempt for this user+test
        // Active = no end_time AND deadline not passed (start_time + duration_min < NOW())
        const [attempts] = await pool.query(
            `SELECT attempt_id, start_time, end_time
             FROM attempts
             WHERE user_id = ? AND test_id = ? AND end_time IS NULL
             ORDER BY start_time DESC
             LIMIT 1`,
            [userId, testId]
        );

        let active_attempt_id = null;
        if (attempts.length > 0) {
            const attempt = attempts[0];
            // Check if deadline has passed
            const [deadlineCheck] = await pool.query(
                `SELECT TIMESTAMPDIFF(SECOND, NOW(), DATE_ADD(start_time, INTERVAL duration_min MINUTE)) as remaining_seconds
                 FROM attempts a JOIN tests t ON t.test_id = a.test_id
                 WHERE a.attempt_id = ?`,
                [attempt.attempt_id]
            );
            if (deadlineCheck.length > 0 && deadlineCheck[0].remaining_seconds > 0) {
                active_attempt_id = attempt.attempt_id;
            }
        }

        res.json({
            test: {
                test_id: test.test_id,
                title: test.title,
                subject: test.subject,
                duration_min: test.duration_min,
                leave_limit: test.leave_limit,
                idle_timeout_seconds: test.idle_timeout_seconds,
                question_count: test.question_count,
                total_marks: test.total_marks,
                active_attempt_id
            }
        });
    } catch (err) {
        console.error('Get instructions error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};