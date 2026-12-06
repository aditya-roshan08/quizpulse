// Attempt Controller: handle starting/resuming test attempts and saving answers
const pool = require('../config/db');

/**
 * Helper: Finalize an attempt if its deadline has passed.
 * - All time math done in SQL (no JavaScript Date) to avoid timezone offsets
 * - Checks if attempt is unfinished (end_time IS NULL) AND deadline (start_time + duration_min) has passed
 * - Scores saved answers (case-insensitive compare)
 * - Saves score and end_time = deadline in one transaction
 * - Idempotent: if end_time is already set, does nothing
 * Returns: { finalized: true, score, end_time, correct, wrong, unanswered, totalMarks } if finalized, { finalized: false } if not needed, or throws error
 */
async function finalizeAttemptIfExpired(attemptId) {
    // Use a transaction to ensure atomicity
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Lock the attempt row for update
        const [attempts] = await conn.query(
            `SELECT a.attempt_id, a.test_id, a.start_time, a.end_time, a.score, t.duration_min
             FROM attempts a
             JOIN tests t ON t.test_id = a.test_id
             WHERE a.attempt_id = ?
             FOR UPDATE`,
            [attemptId]
        );

        if (attempts.length === 0) {
            await conn.rollback();
            return { finalized: false, error: 'Attempt not found' };
        }

        const attempt = attempts[0];

        // If already finished, nothing to do (idempotent)
        if (attempt.end_time) {
            await conn.commit();
            return { finalized: false };
        }

        // Check if deadline has passed: NOW() >= start_time + duration_min minutes
        const [timeCheck] = await conn.query(
            `SELECT CASE WHEN NOW() >= DATE_ADD(a.start_time, INTERVAL t.duration_min MINUTE) THEN 1 ELSE 0 END as deadline_passed
             FROM attempts a JOIN tests t ON t.test_id = a.test_id
             WHERE a.attempt_id = ?`,
            [attemptId]
        );

        if (timeCheck[0].deadline_passed === 0) {
            // Deadline not yet passed
            await conn.commit();
            return { finalized: false };
        }

        // Deadline passed - score the attempt
        const [questions] = await conn.query(
            'SELECT q_id, correct_option, marks FROM questions WHERE test_id = ?',
            [attempt.test_id]
        );
        const [answers] = await conn.query(
            'SELECT q_id, selected_option FROM answers WHERE attempt_id = ?',
            [attemptId]
        );
        const answerMap = {};
        answers.forEach(a => { answerMap[a.q_id] = a.selected_option; });

        let score = 0, correct = 0, wrong = 0, unanswered = 0, totalMarks = 0;
        questions.forEach(q => {
            totalMarks += q.marks;
            const selected = answerMap[q.q_id];
            if (selected === null || selected === undefined) unanswered++;
            else if (selected.toUpperCase() === q.correct_option.toUpperCase()) { score += q.marks; correct++; }
            else wrong++;
        });

        // Update attempt with score and end_time = deadline (all in SQL, no JS Date)
        // deadline = start_time + duration_min minutes
        await conn.query(
            `UPDATE attempts a
             JOIN tests t ON t.test_id = a.test_id
             SET a.score = ?, a.end_time = DATE_ADD(a.start_time, INTERVAL t.duration_min MINUTE)
             WHERE a.attempt_id = ? AND a.end_time IS NULL`,
            [score, attemptId]
        );

        // Fetch the end_time that was recorded by SQL
        const [updated] = await conn.query(
            'SELECT end_time FROM attempts WHERE attempt_id = ?',
            [attemptId]
        );

        await conn.commit();
        return { finalized: true, score, end_time: updated[0].end_time, correct, wrong, unanswered, totalMarks };
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
}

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
            'SELECT test_id, title, subject, duration_min FROM tests WHERE test_id = ?',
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
            // Fetch the actual start_time from DB to avoid timezone issues
            const [attemptRow] = await pool.query(
                'SELECT start_time FROM attempts WHERE attempt_id = ?',
                [result.insertId]
            );
            attempt = { attempt_id: result.insertId, start_time: attemptRow[0].start_time };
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
            subject: test.subject, // include subject for frontend badge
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
// If time expired and not yet submitted, auto-submits and returns result
exports.getAttempt = async (req, res) => {
    try {
        const { attemptId } = req.params;
        const user_id = req.user.user_id; // from verifyToken

        // First, finalize attempt if deadline passed (idempotent helper)
        const finalized = await finalizeAttemptIfExpired(attemptId);
        if (finalized.error) {
            return res.status(404).json({ message: finalized.error });
        }

        // Get attempt with test info (re-fetch in case it was just finalized)
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.start_time, a.end_time, a.score,
                    t.title, t.subject, t.duration_min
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

        // If attempt was just finalized by helper, return result
        if (finalized.finalized) {
            return res.json({
                score: finalized.score,
                total_marks: finalized.totalMarks,
                correct: finalized.correct,
                wrong: finalized.wrong,
                unanswered: finalized.unanswered,
                end_time: finalized.end_time,
                time_expired: true,
                auto_submitted: true
            });
        }

        // Check if attempt is already finished (submitted before deadline)
        if (attempt.end_time) {
            return res.status(400).json({
                message: 'This attempt has already been submitted',
                finished: true,
                attempt_id: attempt.attempt_id
            });
        }

        // Calculate seconds_remaining from server time (deadline = start_time + duration_min)
        const [timeRemaining] = await pool.query(
            `SELECT GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), DATE_ADD(?, INTERVAL ? MINUTE))) as seconds_remaining`,
            [attempt.start_time, attempt.duration_min]
        );
        const secondsRemaining = timeRemaining[0].seconds_remaining;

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
            subject: attempt.subject, // include subject for frontend badge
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
// - Reject if attempt is finished OR time has run out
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

        // First, finalize attempt if deadline passed (idempotent helper)
        const finalized = await finalizeAttemptIfExpired(attemptId);
        if (finalized.error) {
            return res.status(404).json({ message: finalized.error });
        }
        if (finalized.finalized) {
            return res.status(400).json({ message: 'Time has expired for this attempt', time_expired: true });
        }

        // Get attempt with test info (re-fetch in case it was just finalized)
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.start_time, a.end_time, t.duration_min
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

// POST /api/attempts/:attemptId/submit (logged-in student)
// - Check attempt belongs to user
// - If already submitted, return existing result (idempotent)
// - Score all answers by comparing with correct_option (case-insensitive)
// - Save score and end_time = LEAST(NOW(), deadline) so late submits record deadline
// - Return: score, total_marks, correct, wrong, unanswered
exports.submitAttempt = async (req, res) => {
    try {
        const { attemptId } = req.params;
        const user_id = req.user.user_id;

        // Get attempt with test info
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.start_time, a.end_time, a.score, t.duration_min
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
            return res.status(403).json({ message: 'Not authorized to submit this attempt' });
        }

        // If already submitted, return existing result (idempotent)
        if (attempt.end_time) {
            const [result] = await pool.query(
                `SELECT a.score, a.end_time,
                        (SELECT SUM(marks) FROM questions WHERE test_id = ?) as total_marks
                 FROM attempts a WHERE a.attempt_id = ?`,
                [attempt.test_id, attemptId]
            );
            const totalMarks = result[0].total_marks || 0;
            // Need to recalculate correct/wrong/unanswered for response
            const [answers] = await pool.query(
                `SELECT a.q_id, a.selected_option, q.correct_option, q.marks
                 FROM answers a
                 JOIN questions q ON q.q_id = a.q_id
                 WHERE a.attempt_id = ?`,
                [attemptId]
            );
            let correct = 0, wrong = 0, unanswered = 0;
            answers.forEach(ans => {
                if (ans.selected_option === null) {
                    unanswered++;
                } else if (ans.selected_option.toUpperCase() === ans.correct_option.toUpperCase()) {
                    correct++;
                } else {
                    wrong++;
                }
            });
            // Also count questions with no answer row
            const [allQuestions] = await pool.query('SELECT q_id FROM questions WHERE test_id = ?', [attempt.test_id]);
            const answeredQids = new Set(answers.map(a => a.q_id));
            allQuestions.forEach(q => {
                if (!answeredQids.has(q.q_id)) unanswered++;
            });

            return res.json({
                score: result[0].score,
                total_marks: totalMarks,
                correct,
                wrong,
                unanswered,
                end_time: result[0].end_time,
                already_submitted: true
            });
        }

        // Get all questions with correct_option and marks
        const [questions] = await pool.query(
            'SELECT q_id, correct_option, marks FROM questions WHERE test_id = ?',
            [attempt.test_id]
        );

        // Get all saved answers for this attempt
        const [answers] = await pool.query(
            'SELECT q_id, selected_option FROM answers WHERE attempt_id = ?',
            [attemptId]
        );

        // Build answer map for quick lookup
        const answerMap = {};
        answers.forEach(a => {
            answerMap[a.q_id] = a.selected_option;
        });

        // Score each question
        let score = 0;
        let correct = 0, wrong = 0, unanswered = 0;
        let totalMarks = 0;

        questions.forEach(q => {
            totalMarks += q.marks;
            const selected = answerMap[q.q_id];
            if (selected === null || selected === undefined) {
                unanswered++;
            } else if (selected.toUpperCase() === q.correct_option.toUpperCase()) {
                score += q.marks;
                correct++;
            } else {
                wrong++;
            }
        });

        // Save score and end_time = LEAST(NOW(), deadline) so late submit records deadline
        // Join tests table to access duration_min (not a column of attempts)
        await pool.query(
            `UPDATE attempts a
             JOIN tests t ON t.test_id = a.test_id
             SET a.score = ?,
                 a.end_time = LEAST(NOW(), DATE_ADD(a.start_time, INTERVAL t.duration_min MINUTE))
             WHERE a.attempt_id = ? AND a.end_time IS NULL`,
            [score, attemptId]
        );

        // Get the actual end_time that was recorded
        const [updated] = await pool.query(
            'SELECT end_time FROM attempts WHERE attempt_id = ?',
            [attemptId]
        );

        res.json({
            score,
            total_marks: totalMarks,
            correct,
            wrong,
            unanswered,
            end_time: updated[0].end_time
        });
    } catch (err) {
        console.error('Submit attempt error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// GET /api/attempts/:attemptId/result (logged-in student, own attempt)
// Returns result summary for a finished attempt with review array
exports.getResult = async (req, res) => {
    try {
        const { attemptId } = req.params;
        const user_id = req.user.user_id;

        // First, finalize attempt if deadline passed (idempotent helper)
        const finalized = await finalizeAttemptIfExpired(attemptId);
        if (finalized.error) {
            return res.status(404).json({ message: finalized.error });
        }

        // Get attempt with test info (re-fetch in case it was just finalized)
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.start_time, a.end_time, a.score, t.title, t.duration_min, t.subject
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
            return res.status(403).json({ message: 'Not authorized to view this result' });
        }

        // If attempt was just finalized by helper, we have the score already
        if (finalized.finalized) {
            // Build review array from questions and answers
            const [questions] = await pool.query(
                `SELECT q.q_id, q.question_text, q.opt_a, q.opt_b, q.opt_c, q.opt_d, q.marks, q.correct_option,
                        a.selected_option
                 FROM questions q
                 LEFT JOIN answers a ON a.q_id = q.q_id AND a.attempt_id = ?
                 WHERE q.test_id = ?
                 ORDER BY q.q_id`,
                [attemptId, attempt.test_id]
            );

            const review = questions.map(q => {
                const selected = q.selected_option;
                const is_correct = selected !== null && selected !== undefined
                    ? selected.toUpperCase() === q.correct_option.toUpperCase()
                    : false;
                return {
                    question_text: q.question_text,
                    opt_a: q.opt_a,
                    opt_b: q.opt_b,
                    opt_c: q.opt_c,
                    opt_d: q.opt_d,
                    marks: q.marks,
                    selected_option: selected,
                    correct_option: q.correct_option, // only returned for finished attempts
                    is_correct
                };
            });

            // Get focus events count
            const [focusEvents] = await pool.query(
                'SELECT COUNT(*) as count FROM attempt_events WHERE attempt_id = ?',
                [attemptId]
            );

            return res.json({
                attempt_id: attempt.attempt_id,
                test_id: attempt.test_id, // include test_id for leaderboard link
                test_title: attempt.title,
                subject: attempt.subject, // include subject for frontend badge
                score: finalized.score,
                total_marks: finalized.totalMarks,
                correct: finalized.correct,
                wrong: finalized.wrong,
                unanswered: finalized.unanswered,
                start_time: attempt.start_time,
                end_time: finalized.end_time,
                duration_min: attempt.duration_min,
                focus_events: focusEvents[0].count,
                review
            });
        }

        // Must be finished - only return "not finished" if deadline genuinely not passed
        if (!attempt.end_time) {
            return res.status(400).json({ message: 'Attempt not finished yet', attempt_id: attemptId });
        }

        // Get total marks
        const [totalResult] = await pool.query(
            'SELECT SUM(marks) as total_marks FROM questions WHERE test_id = ?',
            [attempt.test_id]
        );
        const totalMarks = totalResult[0].total_marks || 0;

        // Get all questions with answers and correct_option for review
        const [questions] = await pool.query(
            `SELECT q.q_id, q.question_text, q.opt_a, q.opt_b, q.opt_c, q.opt_d, q.marks, q.correct_option,
                    a.selected_option
             FROM questions q
             LEFT JOIN answers a ON a.q_id = q.q_id AND a.attempt_id = ?
             WHERE q.test_id = ?
             ORDER BY q.q_id`,
            [attemptId, attempt.test_id]
        );

        let correct = 0, wrong = 0, unanswered = 0;
        const review = questions.map(q => {
            const selected = q.selected_option;
            const is_correct = selected !== null && selected !== undefined
                ? selected.toUpperCase() === q.correct_option.toUpperCase()
                : false;
            if (selected === null || selected === undefined) unanswered++;
            else if (is_correct) correct++;
            else wrong++;
            return {
                question_text: q.question_text,
                opt_a: q.opt_a,
                opt_b: q.opt_b,
                opt_c: q.opt_c,
                opt_d: q.opt_d,
                marks: q.marks,
                selected_option: selected,
                correct_option: q.correct_option, // only returned for finished attempts
                is_correct
            };
        });

        // Get focus events count
        const [focusEvents] = await pool.query(
            'SELECT COUNT(*) as count FROM attempt_events WHERE attempt_id = ?',
            [attemptId]
        );

        res.json({
            attempt_id: attempt.attempt_id,
            test_id: attempt.test_id, // include test_id for leaderboard link
            test_title: attempt.title,
            subject: attempt.subject, // include subject for frontend badge
            score: attempt.score,
            total_marks: totalMarks,
            correct,
            wrong,
            unanswered,
            start_time: attempt.start_time,
            end_time: attempt.end_time,
            duration_min: attempt.duration_min,
            focus_events: focusEvents[0].count,
            review
        });
    } catch (err) {
        console.error('Get result error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// GET /api/attempts/my (logged-in student)
// Returns the student's finished attempts, newest first
exports.getMyAttempts = async (req, res) => {
    try {
        const user_id = req.user.user_id;

        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.test_id, a.start_time, a.end_time, a.score,
                    t.title, t.subject,
                    (SELECT SUM(marks) FROM questions WHERE test_id = t.test_id) as total_marks
             FROM attempts a
             JOIN tests t ON t.test_id = a.test_id
             WHERE a.user_id = ? AND a.end_time IS NOT NULL
             ORDER BY a.end_time DESC`,
            [user_id]
        );

        const result = attempts.map(a => ({
            attempt_id: a.attempt_id,
            test_title: a.title,
            subject: a.subject,
            score: a.score,
            total_marks: a.total_marks || 0,
            end_time: a.end_time,
            percentage: a.total_marks > 0 ? Math.round((a.score / a.total_marks) * 100) : 0
        }));

        res.json(result);
    } catch (err) {
        console.error('Get my attempts error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// POST /api/attempts/:attemptId/events (logged-in student)
// Body: { type: "left_page", away_seconds: <integer> }
// - Check attempt belongs to user (403 if not)
// - Check attempt not finished and deadline not passed (400)
// - Validate type is "left_page" (400)
// - Validate away_seconds is integer 1-3600 (400)
// - Cap 100 events per attempt (429 after that)
// - Insert event and return total count for this attempt
exports.recordEvent = async (req, res) => {
    try {
        const { attemptId } = req.params;
        const { type, away_seconds } = req.body;
        const user_id = req.user.user_id;

        // Validate input
        if (type !== 'left_page') {
            return res.status(400).json({ message: 'Invalid event type. Only "left_page" is allowed.' });
        }

        const awaySecs = Number(away_seconds);
        if (!Number.isInteger(awaySecs) || awaySecs < 1 || awaySecs > 3600) {
            return res.status(400).json({ message: 'away_seconds must be an integer between 1 and 3600' });
        }

        // Get attempt with test info
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.start_time, a.end_time, a.score, t.duration_min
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
            return res.status(403).json({ message: 'Not authorized to record events for this attempt' });
        }

        // Check if attempt is already finished
        if (attempt.end_time) {
            return res.status(400).json({ message: 'Cannot record events for a finished attempt' });
        }

        // Check if deadline has passed (using SQL time math)
        const [timeCheck] = await pool.query(
            `SELECT CASE WHEN NOW() >= DATE_ADD(a.start_time, INTERVAL t.duration_min MINUTE) THEN 1 ELSE 0 END as deadline_passed
             FROM attempts a JOIN tests t ON t.test_id = a.test_id
             WHERE a.attempt_id = ?`,
            [attemptId]
        );

        if (timeCheck[0].deadline_passed === 1) {
            return res.status(400).json({ message: 'Time has expired for this attempt', time_expired: true });
        }

        // Check event count cap (100 events per attempt)
        const [eventCount] = await pool.query(
            'SELECT COUNT(*) as count FROM attempt_events WHERE attempt_id = ?',
            [attemptId]
        );

        if (eventCount[0].count >= 100) {
            return res.status(429).json({ message: 'Maximum number of events (100) reached for this attempt' });
        }

        // Insert the event
        await pool.query(
            'INSERT INTO attempt_events (attempt_id, event_type, away_seconds) VALUES (?, ?, ?)',
            [attemptId, type, awaySecs]
        );

        // Get updated total count
        const [updatedCount] = await pool.query(
            'SELECT COUNT(*) as count FROM attempt_events WHERE attempt_id = ?',
            [attemptId]
        );

        res.json({ count: updatedCount[0].count });
    } catch (err) {
        console.error('Record event error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};