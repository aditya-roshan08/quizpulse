// Attempt Controller: handle starting/resuming test attempts and saving answers
const pool = require('../config/db');

// POST /api/attempts/start (student only)
// Body: { test_id }
// - If student has unfinished attempt for this test (end_time NULL and time not expired), return it (resume)
// - Otherwise create new attempt with server-side start_time = NOW()
// - Return: attempt_id, test title, duration_min, seconds_remaining, questions (no correct_option)
exports.startAttempt = async (req, res) => {
    try {
        const { test_id } = req.body;
        const user_id = req.user.user_id; // from verifyToken

        // Validate input
        if (!test_id) {
            return res.status(400).json({ message: 'test_id is required' });
        }

        // Check if test exists and has questions
        const [tests] = await pool.query(
            'SELECT test_id, title, duration_min FROM tests WHERE test_id = ?',
            [test_id]
        );
        if (tests.length === 0) {
            return res.status(404).json({ message: 'Test not found' });
        }
        const test = tests[0];

        // Check if test has questions
        const [questionsCount] = await pool.query(
            'SELECT COUNT(*) as count FROM questions WHERE test_id = ?',
            [test_id]
        );
        if (questionsCount[0].count === 0) {
            return res.status(400).json({ message: 'This test has no questions' });
        }

        // Check for existing unfinished attempt (resume case)
        // Unfinished = end_time IS NULL AND time not expired
        const [existingAttempts] = await pool.query(
            `SELECT a.attempt_id, a.start_time, a.end_time
             FROM attempts a
             WHERE a.user_id = ? AND a.test_id = ? AND a.end_time IS NULL
             ORDER BY a.start_time DESC LIMIT 1`,
            [user_id, test_id]
        );

        let attempt;
        let isResume = false;

        if (existingAttempts.length > 0) {
            // Check if time has expired for this attempt
            const attemptData = existingAttempts[0];
            const [timeCheck] = await pool.query(
                `SELECT TIMESTAMPDIFF(SECOND, ?, NOW()) as elapsed,
                        ? * 60 as total_seconds`,
                [attemptData.start_time, test.duration_min]
            );
            const elapsed = timeCheck[0].elapsed;
            const totalSeconds = timeCheck[0].total_seconds;

            if (elapsed < totalSeconds) {
                // Time not expired - resume this attempt
                attempt = attemptData;
                isResume = true;
            }
            // If time expired, fall through to create new attempt
        }

        if (!isResume) {
            // Create new attempt with server-side start_time = NOW()
            const [result] = await pool.query(
                'INSERT INTO attempts (user_id, test_id, start_time) VALUES (?, ?, NOW())',
                [user_id, test_id]
            );
            attempt = { attempt_id: result.insertId, start_time: new Date() };
        }

        // Fetch questions for this test (WITHOUT correct_option)
        const [questions] = await pool.query(
            'SELECT q_id, question_text, opt_a, opt_b, opt_c, opt_d, marks FROM questions WHERE test_id = ? ORDER BY q_id',
            [test_id]
        );

        // Calculate seconds_remaining from server time
        const [timeRemaining] = await pool.query(
            `SELECT GREATEST(0, ? * 60 - TIMESTAMPDIFF(SECOND, ?, NOW())) as seconds_remaining`,
            [test.duration_min, attempt.start_time]
        );

        res.json({
            attempt_id: attempt.attempt_id,
            test_title: test.title,
            duration_min: test.duration_min,
            seconds_remaining: timeRemaining[0].seconds_remaining,
            questions,
            is_resume: isResume
        });
    } catch (err) {
        console.error('Start attempt error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// GET /api/attempts/:attemptId (logged-in user)
// Returns attempt details with questions (no correct_option) and server-calculated seconds_remaining
// Checks attempt belongs to logged-in user (403 if not)
// Returns 404 if attempt doesn't exist
// Returns clear status if attempt is finished or time expired
exports.getAttempt = async (req, res) => {
    try {
        const { attemptId } = req.params;
        const user_id = req.user.user_id; // from verifyToken

        // Get attempt with test info
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.start_time, a.end_time,
                    t.title, t.duration_min
             FROM attempts a
             JOIN tests t ON t.test_id = a.test_id
             WHERE a.attempt_id = ?`,
            [attemptId]
        );

        if (attempts.length === 0) {
            return res.status(404).json({ message: 'Attempt not found' });
        }

        const attempt = attempts[0];

        // Check ownership
        if (attempt.user_id !== user_id) {
            return res.status(403).json({ message: 'Not authorized to view this attempt' });
        }

        // Check if attempt is already finished
        if (attempt.end_time) {
            return res.status(400).json({
                message: 'This attempt has already been submitted',
                finished: true,
                attempt_id: attempt.attempt_id
            });
        }

        // Calculate seconds_remaining from server time
        const [timeRemaining] = await pool.query(
            `SELECT GREATEST(0, ? * 60 - TIMESTAMPDIFF(SECOND, ?, NOW())) as seconds_remaining,
                    CASE WHEN ? * 60 - TIMESTAMPDIFF(SECOND, ?, NOW()) <= 0 THEN 1 ELSE 0 END as time_expired`,
            [attempt.duration_min, attempt.start_time, attempt.duration_min, attempt.start_time]
        );

        const secondsRemaining = timeRemaining[0].seconds_remaining;
        const timeExpired = timeRemaining[0].time_expired === 1;

        if (timeExpired) {
            return res.status(400).json({
                message: 'Time has expired for this attempt',
                time_expired: true,
                attempt_id: attempt.attempt_id
            });
        }

        // Fetch questions for this test (WITHOUT correct_option)
        const [questions] = await pool.query(
            'SELECT q_id, question_text, opt_a, opt_b, opt_c, opt_d, marks FROM questions WHERE test_id = ? ORDER BY q_id',
            [attempt.test_id]
        );

        // Fetch saved answers for this attempt
        const [savedAnswers] = await pool.query(
            'SELECT q_id, selected_option, is_marked FROM answers WHERE attempt_id = ?',
            [attemptId]
        );

        // Convert to object for easy lookup: { q_id: { selected_option, is_marked } }
        const answersMap = {};
        savedAnswers.forEach(a => {
            answersMap[a.q_id] = {
                selected_option: a.selected_option,
                is_marked: Boolean(a.is_marked)
            };
        });

        res.json({
            attempt_id: attempt.attempt_id,
            test_title: attempt.title,
            duration_min: attempt.duration_min,
            seconds_remaining: secondsRemaining,
            questions,
            answers: answersMap,
            is_resume: true // always true for GET since attempt exists
        });
    } catch (err) {
        console.error('Get attempt error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// PUT /api/attempts/:attemptId/answer (logged-in student)
// Body: { q_id, selected_option, is_marked }
// - Check attempt belongs to user, not finished, question belongs to test
// - Upsert answer (insert if missing, update if exists)
// - selected_option may be null (cleared), store in UPPERCASE
exports.saveAnswer = async (req, res) => {
    try {
        const { attemptId } = req.params;
        const { q_id, selected_option, is_marked } = req.body;
        const user_id = req.user.user_id;

        // Validate input
        if (!q_id) {
            return res.status(400).json({ message: 'q_id is required' });
        }
        if (selected_option !== null && selected_option !== undefined && !['A', 'B', 'C', 'D'].includes(selected_option.toUpperCase())) {
            return res.status(400).json({ message: 'selected_option must be A, B, C, D or null' });
        }

        // Get attempt with test info
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.end_time
             FROM attempts a
             WHERE a.attempt_id = ?`,
            [attemptId]
        );

        if (attempts.length === 0) {
            return res.status(404).json({ message: 'Attempt not found' });
        }

        const attempt = attempts[0];

        // Check ownership
        if (attempt.user_id !== user_id) {
            return res.status(403).json({ message: 'Not authorized to modify this attempt' });
        }

        // Check if attempt is already finished
        if (attempt.end_time) {
            return res.status(400).json({ message: 'This attempt has already been submitted', finished: true });
        }

        // Check if question belongs to this test
        const [questions] = await pool.query(
            'SELECT q_id FROM questions WHERE q_id = ? AND test_id = ?',
            [q_id, attempt.test_id]
        );

        if (questions.length === 0) {
            return res.status(400).json({ message: 'Question does not belong to this test' });
        }

        // Upsert answer: insert if missing, update if exists
        const optionToSave = selected_option ? selected_option.toUpperCase() : null;
        const marked = is_marked ? 1 : 0;

        await pool.query(
            `INSERT INTO answers (attempt_id, q_id, selected_option, is_marked)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE selected_option = VALUES(selected_option), is_marked = VALUES(is_marked)`,
            [attemptId, q_id, optionToSave, marked]
        );

        res.json({ success: true, message: 'Answer saved' });
    } catch (err) {
        console.error('Save answer error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};