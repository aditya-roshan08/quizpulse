// Attempt Controller: handle starting/resuming test attempts and saving answers
const pool = require('../config/db');

/**
 * Shared SQL: check if an attempt's deadline has passed.
 * Returns: { deadline_passed: boolean, seconds_remaining: number, deadline: datetime }
 * All time math in SQL using TIMESTAMPDIFF/DATE_ADD/NOW().
 */
async function getAttemptDeadlineStatus(conn, attemptId) {
    const [rows] = await conn.query(
        `SELECT
             TIMESTAMPDIFF(SECOND, NOW(), DATE_ADD(a.start_time, INTERVAL t.duration_min MINUTE)) as seconds_remaining,
             DATE_ADD(a.start_time, INTERVAL t.duration_min MINUTE) as deadline,
             CASE WHEN NOW() >= DATE_ADD(a.start_time, INTERVAL t.duration_min MINUTE) THEN 1 ELSE 0 END as deadline_passed
         FROM attempts a
         JOIN tests t ON t.test_id = a.test_id
         WHERE a.attempt_id = ?`,
        [attemptId]
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
        deadline_passed: r.deadline_passed === 1,
        seconds_remaining: Math.max(0, r.seconds_remaining),
        deadline: r.deadline
    };
}

/**
 * Helper: Finalize an attempt with a given reason.
 * - All time math done in SQL (no JavaScript Date) to avoid timezone offsets
 * - Uses single UPDATE joined to tests table
 * - If end_time IS NULL: scores saved answers (case-insensitive), sets end_time = LEAST(NOW(), deadline) and submit_reason = reason
 * - Idempotent: if end_time is already set, does nothing (returns { finalized: false })
 * - Reasons: 'manual', 'time_up', 'left_page', 'idle'
 * Returns: { finalized: true, score, end_time, submit_reason, correct, wrong, unanswered, totalMarks } if finalized, { finalized: false } if already finished
 */
async function finalizeAttempt(attemptId, reason) {
    // Validate reason
    const validReasons = ['manual', 'time_up', 'left_page', 'idle'];
    if (!validReasons.includes(reason)) {
        throw new Error('Invalid submit reason');
    }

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

        // Score the attempt (case-insensitive compare)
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

        let updatedEndTime = null;
        let finalized = false;

        // Update attempt with score, end_time = deadline (if time_up) or NOW(), and submit_reason
        // Only finalize if deadline has passed (for time_up) or immediately for other reasons
        if (reason === 'time_up') {
            // For time_up, only finalize if deadline has passed
            const [result] = await conn.query(
                `UPDATE attempts a
                 JOIN tests t ON t.test_id = a.test_id
                 SET a.score = ?,
                     a.end_time = DATE_ADD(a.start_time, INTERVAL t.duration_min MINUTE),
                     a.submit_reason = ?
                 WHERE a.attempt_id = ? AND a.end_time IS NULL
                   AND NOW() >= DATE_ADD(a.start_time, INTERVAL t.duration_min MINUTE)`,
                [score, reason, attemptId]
            );
            // Only finalized if a row was actually updated
            if (result.affectedRows > 0) {
                finalized = true;
                const [updated] = await conn.query(
                    'SELECT end_time FROM attempts WHERE attempt_id = ?',
                    [attemptId]
                );
                updatedEndTime = updated[0].end_time;
            }
        } else {
            // For manual, left_page, idle: finalize immediately
            const [result] = await conn.query(
                `UPDATE attempts a
                 JOIN tests t ON t.test_id = a.test_id
                 SET a.score = ?,
                     a.end_time = NOW(),
                     a.submit_reason = ?
                 WHERE a.attempt_id = ? AND a.end_time IS NULL`,
                [score, reason, attemptId]
            );
            if (result.affectedRows > 0) {
                finalized = true;
                const [updated] = await conn.query(
                    'SELECT end_time FROM attempts WHERE attempt_id = ?',
                    [attemptId]
                );
                updatedEndTime = updated[0].end_time;
            }
        }

        await conn.commit();
        if (finalized) {
            return { finalized: true, score, end_time: updatedEndTime, submit_reason: reason, correct, wrong, unanswered, totalMarks };
        }
        return { finalized: false };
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
// - Return: attempt_id, test title, duration_min, seconds_remaining, questions (no correct_option), leave_limit, idle_timeout_seconds
exports.startAttempt = async (req, res) => {
    try {
        const { test_id } = req.body;
        const user_id = req.user.user_id; // from verifyToken

        // Validate input
        if (!test_id) {
            return res.status(400).json({ message: 'test_id is required' });
        }

        // Check if test exists and has questions, also fetch leave_limit and idle_timeout_seconds
        const [tests] = await pool.query(
            'SELECT test_id, title, subject, duration_min, leave_limit, idle_timeout_seconds FROM tests WHERE test_id = ?',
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
            subject: test.subject,
            duration_min: test.duration_min,
            seconds_remaining: timeRemaining[0].seconds_remaining,
            questions,
            is_resume: isResume,
            leave_limit: test.leave_limit,
            idle_timeout_seconds: test.idle_timeout_seconds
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
// If time expired and not yet submitted, returns time_expired flag
// Also returns: leave_limit, idle_timeout_seconds, left_count (count of left_page events)
exports.getAttempt = async (req, res) => {
    try {
        const { attemptId } = req.params;
        const user_id = req.user.user_id; // from verifyToken

        // Get attempt with test info
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.start_time, a.end_time, a.score, a.submit_reason,
                    t.title, t.subject, t.duration_min, t.leave_limit, t.idle_timeout_seconds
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

        // Use shared SQL function for deadline status (consistent with saveAnswer)
        const conn = await pool.getConnection();
        let deadlineStatus;
        try {
            deadlineStatus = await getAttemptDeadlineStatus(conn, attemptId);
        } finally {
            conn.release();
        }

        if (!deadlineStatus) {
            return res.status(404).json({ message: 'Attempt not found' });
        }

        const secondsRemaining = deadlineStatus.seconds_remaining;

        // If time expired, return flag for frontend to handle
        if (secondsRemaining <= 0) {
            return res.json({
                time_expired: true,
                auto_submitted: true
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

        // Count left_page events for this attempt
        const [leftCount] = await pool.query(
            `SELECT COUNT(*) as count FROM attempt_events WHERE attempt_id = ? AND event_type = 'left_page'`,
            [attemptId]
        );

        res.json({
            attempt_id: attempt.attempt_id,
            test_title: attempt.title,
            subject: attempt.subject,
            duration_min: attempt.duration_min,
            seconds_remaining: secondsRemaining,
            questions,
            answers: answersMap,
            is_resume: true,
            leave_limit: attempt.leave_limit,
            idle_timeout_seconds: attempt.idle_timeout_seconds,
            left_count: leftCount[0].count,
            end_time: attempt.end_time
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

        // Get attempt with test info first (need it for ownership and deadline check)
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

        // Check if deadline has passed using shared SQL function
        const conn = await pool.getConnection();
        try {
            const deadlineStatus = await getAttemptDeadlineStatus(conn, attemptId);
            if (deadlineStatus && deadlineStatus.deadline_passed) {
                // Deadline passed - finalize with time_up reason
                const finalized = await finalizeAttempt(attemptId, 'time_up');
                if (finalized.finalized) {
                    return res.status(400).json({ message: 'Time has expired for this attempt', time_expired: true });
                }
            }
        } finally {
            conn.release();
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
// - submit_reason = 'manual'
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

        // Helper to build submit response from attempt data
        const buildSubmitResponse = async (attemptData, submitReason) => {
            const totalMarks = attemptData.total_marks || 0;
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
            const [allQuestions] = await pool.query('SELECT q_id FROM questions WHERE test_id = ?', [attemptData.test_id]);
            const answeredQids = new Set(answers.map(a => a.q_id));
            allQuestions.forEach(q => {
                if (!answeredQids.has(q.q_id)) unanswered++;
            });

            return {
                score: Number(attemptData.score) || 0,
                total_marks: Number(totalMarks) || 0,
                correct,
                wrong,
                unanswered,
                end_time: attemptData.end_time,
                submit_reason: submitReason
            };
        };

        // If already submitted, return existing result (idempotent)
        if (attempt.end_time) {
            const [result] = await pool.query(
                `SELECT a.score, a.end_time, a.submit_reason,
                        (SELECT SUM(marks) FROM questions WHERE test_id = ?) as total_marks,
                        a.test_id
                 FROM attempts a WHERE a.attempt_id = ?`,
                [attempt.test_id, attemptId]
            );
            const response = await buildSubmitResponse(result[0], result[0].submit_reason);
            response.already_submitted = true;
            return res.json(response);
        }

        // Use the shared finalizeAttempt with 'manual' reason
        const finalized = await finalizeAttempt(attemptId, 'manual');

        if (!finalized.finalized) {
            // Race condition: another request finalized it. Fetch and return existing result.
            const [result] = await pool.query(
                `SELECT a.score, a.end_time, a.submit_reason,
                        (SELECT SUM(marks) FROM questions WHERE test_id = ?) as total_marks,
                        a.test_id
                 FROM attempts a WHERE a.attempt_id = ?`,
                [attempt.test_id, attemptId]
            );
            if (result.length > 0 && result[0].end_time) {
                const response = await buildSubmitResponse(result[0], result[0].submit_reason);
                response.already_submitted = true;
                return res.json(response);
            }
            return res.status(400).json({ message: 'Attempt already finished' });
        }

        res.json({
            score: Number(finalized.score) || 0,
            total_marks: Number(finalized.totalMarks) || 0,
            correct: finalized.correct,
            wrong: finalized.wrong,
            unanswered: finalized.unanswered,
            end_time: finalized.end_time,
            submit_reason: finalized.submit_reason
        });
    } catch (err) {
        console.error('Submit attempt error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// GET /api/attempts/:attemptId/result (logged-in student, own attempt)
// Returns result summary for a finished attempt with review array
// Also returns: submit_reason, left_count, idle_warnings
exports.getResult = async (req, res) => {
    try {
        const { attemptId } = req.params;
        const user_id = req.user.user_id;

        // First, finalize attempt if deadline passed (idempotent helper)
        const finalized = await finalizeAttempt(attemptId, 'time_up');
        if (finalized.error) {
            return res.status(404).json({ message: finalized.error });
        }

        // Get attempt with test info (re-fetch in case it was just finalized)
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.start_time, a.end_time, a.score, a.submit_reason, t.title, t.duration_min, t.subject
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
                    correct_option: q.correct_option,
                    is_correct
                };
            });

            // Get event counts
            const [leftCount] = await pool.query(
                `SELECT COUNT(*) as count FROM attempt_events WHERE attempt_id = ? AND event_type = 'left_page'`,
                [attemptId]
            );
            const [idleWarnings] = await pool.query(
                `SELECT COUNT(*) as count FROM attempt_events WHERE attempt_id = ? AND event_type = 'idle_warning'`,
                [attemptId]
            );

            return res.json({
                attempt_id: attempt.attempt_id,
                test_id: attempt.test_id,
                test_title: attempt.title,
                subject: attempt.subject,
                score: Number(finalized.score) || 0,
                total_marks: Number(finalized.totalMarks) || 0,
                correct: finalized.correct,
                wrong: finalized.wrong,
                unanswered: finalized.unanswered,
                start_time: attempt.start_time,
                end_time: finalized.end_time,
                submit_reason: finalized.submit_reason,
                duration_min: attempt.duration_min,
                left_count: leftCount[0].count,
                idle_warnings: idleWarnings[0].count,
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
                correct_option: q.correct_option,
                is_correct
            };
        });

        // Get event counts
        const [leftCount] = await pool.query(
            `SELECT COUNT(*) as count FROM attempt_events WHERE attempt_id = ? AND event_type = 'left_page'`,
            [attemptId]
        );
        const [idleWarnings] = await pool.query(
            `SELECT COUNT(*) as count FROM attempt_events WHERE attempt_id = ? AND event_type = 'idle_warning'`,
            [attemptId]
        );

        res.json({
            attempt_id: attempt.attempt_id,
            test_id: attempt.test_id,
            test_title: attempt.title,
            subject: attempt.subject,
            score: Number(attempt.score) || 0,
            total_marks: Number(totalMarks) || 0,
            correct,
            wrong,
            unanswered,
            start_time: attempt.start_time,
            end_time: attempt.end_time,
            submit_reason: attempt.submit_reason,
            duration_min: attempt.duration_min,
            left_count: leftCount[0].count,
            idle_warnings: idleWarnings[0].count,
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
// Body: { type: "left_page" | "idle_warning" | "idle_timeout", away_seconds: <integer> }
// - Validate: attempt belongs to user (403), not finished (400), type allowed (400), away_seconds integer 0-3600 if given (400), max 100 events per attempt (429)
// - If deadline passed: call finalizeAttempt(id, 'time_up') and return { auto_submitted: true, reason: 'time_up' }
// - 'left_page': insert row, count this attempt's left_page events; if test's leave_limit > 0 and count >= leave_limit, call finalizeAttempt(id, 'left_page') and return { auto_submitted: true, reason: 'left_page', count, leave_limit }; otherwise return { auto_submitted: false, count, leave_limit }
// - 'idle_warning': insert row, return { auto_submitted: false }
// - 'idle_timeout': only if test's idle_timeout_seconds > 0, call finalizeAttempt(id, 'idle') and return { auto_submitted: true, reason: 'idle' }; if idle is 0, return 400
exports.recordEvent = async (req, res) => {
    try {
        const { attemptId } = req.params;
        const { type, away_seconds } = req.body;
        const user_id = req.user.user_id;

        // Validate event type
        const allowedTypes = ['left_page', 'idle_warning', 'idle_timeout'];
        if (!allowedTypes.includes(type)) {
            return res.status(400).json({ message: 'Invalid event type. Allowed: left_page, idle_warning, idle_timeout' });
        }

        // Validate away_seconds if provided
        if (away_seconds !== undefined && away_seconds !== null) {
            const awaySecs = Number(away_seconds);
            if (!Number.isInteger(awaySecs) || awaySecs < 0 || awaySecs > 3600) {
                return res.status(400).json({ message: 'away_seconds must be an integer between 0 and 3600' });
            }
        }

        // Get attempt with test info (including leave_limit and idle_timeout_seconds)
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.start_time, a.end_time, t.duration_min, t.leave_limit, t.idle_timeout_seconds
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
            // Deadline passed - auto-submit with time_up reason
            const finalized = await finalizeAttempt(attemptId, 'time_up');
            if (finalized.finalized) {
                return res.json({ auto_submitted: true, reason: 'time_up' });
            }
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

        const awaySecs = away_seconds !== undefined && away_seconds !== null ? Number(away_seconds) : 0;

        // Handle different event types
        if (type === 'left_page') {
            // Insert the event
            await pool.query(
                'INSERT INTO attempt_events (attempt_id, event_type, away_seconds) VALUES (?, ?, ?)',
                [attemptId, type, awaySecs]
            );

            // Count left_page events for this attempt
            const [leftCount] = await pool.query(
                `SELECT COUNT(*) as count FROM attempt_events WHERE attempt_id = ? AND event_type = 'left_page'`,
                [attemptId]
            );

            const count = leftCount[0].count;
            const leaveLimit = attempt.leave_limit;

            // If leave_limit > 0 and count >= leave_limit, auto-submit
            if (leaveLimit > 0 && count >= leaveLimit) {
                const finalized = await finalizeAttempt(attemptId, 'left_page');
                if (finalized.finalized) {
                    return res.json({ auto_submitted: true, reason: 'left_page', count, leave_limit: leaveLimit });
                }
            }

            return res.json({ auto_submitted: false, count, leave_limit: leaveLimit });
        }

        if (type === 'idle_warning') {
            // Insert the event
            await pool.query(
                'INSERT INTO attempt_events (attempt_id, event_type, away_seconds) VALUES (?, ?, ?)',
                [attemptId, type, awaySecs]
            );

            return res.json({ auto_submitted: false });
        }

        if (type === 'idle_timeout') {
            // Only allowed if test's idle_timeout_seconds > 0
            if (attempt.idle_timeout_seconds <= 0) {
                return res.status(400).json({ message: 'Idle timeout not enabled for this test' });
            }

            // Insert the event
            await pool.query(
                'INSERT INTO attempt_events (attempt_id, event_type, away_seconds) VALUES (?, ?, ?)',
                [attemptId, type, awaySecs]
            );

            // Auto-submit with idle reason
            const finalized = await finalizeAttempt(attemptId, 'idle');
            if (finalized.finalized) {
                return res.json({ auto_submitted: true, reason: 'idle' });
            }

            return res.status(400).json({ message: 'Attempt already finished' });
        }

        // Should not reach here
        return res.status(400).json({ message: 'Unhandled event type' });
    } catch (err) {
        console.error('Record event error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// GET /api/attempts/:attemptId/events - get events for an attempt
// Returns: { events: [{ event_id, event_type, away_seconds, occurred_at }, ...] }
exports.getEvents = async (req, res) => {
    try {
        const { attemptId } = req.params;
        const user_id = req.user.user_id;

        // Get attempt with test info
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.test_id, a.start_time, a.end_time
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
            return res.status(403).json({ message: 'Not authorized to view events for this attempt' });
        }

        // Fetch events
        const [events] = await pool.query(
            `SELECT event_id, event_type, away_seconds, occurred_at
             FROM attempt_events
             WHERE attempt_id = ?
             ORDER BY occurred_at`,
            [attemptId]
        );

        res.json({ events });
    } catch (err) {
        console.error('Get events error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};