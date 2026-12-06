// Leaderboard Controller: handles per-test leaderboard
const pool = require('../config/db');

/**
 * GET /api/tests/:testId/leaderboard
 * Returns top 10 students by best attempt for a test, plus current user's rank
 * - Only FINISHED attempts (end_time IS NOT NULL) of students (role student)
 * - One row per student: BEST attempt (highest score; tie-break: least time, then earliest)
 * - Rank by score desc, then time asc; equal score AND time share rank
 * - Returns: { test: {title, subject}, leaderboard: [...], me: {...} }
 */
exports.getLeaderboard = async (req, res) => {
    try {
        const { testId } = req.params;
        const userId = req.user.user_id; // from verifyToken
        const userRole = req.user.role;

        // Verify test exists
        const [tests] = await pool.query(
            'SELECT test_id, title, subject, duration_min FROM tests WHERE test_id = ?',
            [testId]
        );

        if (tests.length === 0) {
            return res.status(404).json({ message: 'Test not found' });
        }
        const test = tests[0];

        // Get total marks for this test
        const [totalMarksResult] = await pool.query(
            'SELECT SUM(marks) as total_marks FROM questions WHERE test_id = ?',
            [testId]
        );
        const totalMarks = totalMarksResult[0].total_marks || 0;

        // Get all FINISHED attempts by students (role = 'student') for this test
        // Join with users to get name and role, filter to students only
        const [attempts] = await pool.query(
            `SELECT a.attempt_id, a.user_id, a.start_time, a.end_time, a.score,
                    u.name, u.role
             FROM attempts a
             JOIN users u ON u.user_id = a.user_id
             WHERE a.test_id = ? AND a.end_time IS NOT NULL AND u.role = 'student'
             ORDER BY a.user_id, a.score DESC,
                      TIMESTAMPDIFF(SECOND, a.start_time, a.end_time) ASC,
                      a.start_time ASC`,
            [testId]
        );

        // For each student, pick their BEST attempt
        // Since ordered by user_id then score desc then time asc then start_time asc,
        // the first row for each user_id is their best attempt
        const bestAttemptsByUser = new Map();
        attempts.forEach(attempt => {
            if (!bestAttemptsByUser.has(attempt.user_id)) {
                bestAttemptsByUser.set(attempt.user_id, attempt);
            }
        });

        // Convert to array and compute time_seconds
        const leaderboardData = Array.from(bestAttemptsByUser.values()).map(a => ({
            attempt_id: a.attempt_id,
            user_id: a.user_id,
            name: a.name,
            score: a.score,
            total_marks: totalMarks,
            time_seconds: Math.max(0, Math.floor(
                (new Date(a.end_time).getTime() - new Date(a.start_time).getTime()) / 1000
            ))
        }));

        // Sort by score desc, then time_seconds asc
        leaderboardData.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return a.time_seconds - b.time_seconds;
        });

        // Assign ranks (equal score AND time share rank)
        let rank = 1;
        leaderboardData.forEach((entry, index) => {
            if (index > 0) {
                const prev = leaderboardData[index - 1];
                if (prev.score === entry.score && prev.time_seconds === entry.time_seconds) {
                    // Same rank as previous
                    entry.rank = prev.rank;
                } else {
                    // Rank = position in sorted list (1-indexed)
                    entry.rank = index + 1;
                }
            } else {
                entry.rank = 1;
            }
            // Add percentage
            entry.percentage = totalMarks > 0 ? Math.round((entry.score / totalMarks) * 100) : 0;
        });

        // Top 10 for leaderboard
        const top10 = leaderboardData.slice(0, 10).map(({ user_id, attempt_id, ...rest }) => rest);

        // Find current user's entry (if student with finished attempt)
        let me = null;
        if (userRole === 'student') {
            const myEntry = leaderboardData.find(e => e.user_id === userId);
            if (myEntry) {
                // Check if this rank is shared (tied) with other students
                const tiedCount = leaderboardData.filter(e =>
                    e.rank === myEntry.rank && e.user_id !== userId
                ).length;
                me = {
                    rank: myEntry.rank,
                    name: myEntry.name,
                    score: myEntry.score,
                    total_marks: myEntry.total_marks,
                    percentage: myEntry.percentage,
                    time_seconds: myEntry.time_seconds,
                    tied: tiedCount > 0
                };
            }
        }

        res.json({
            test: {
                title: test.title,
                subject: test.subject
            },
            leaderboard: top10,
            me,
            // total distinct students with finished attempts for this test
            total_participants: leaderboardData.length
        });
    } catch (err) {
        console.error('Get leaderboard error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};