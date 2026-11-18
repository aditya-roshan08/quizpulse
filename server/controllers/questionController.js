// Question Controller: handles question CRUD (admin only)
const pool = require('../config/db');

// POST /api/tests/:id/questions (admin only)
// Body: { question_text, opt_a, opt_b, opt_c, opt_d, correct_option, marks }
// correct_option must be 'A', 'B', 'C', or 'D'
exports.addQuestion = async (req, res) => {
    try {
        const { id } = req.params; // test_id
        const { question_text, opt_a, opt_b, opt_c, opt_d, correct_option, marks } = req.body;

        // Validate test exists
        const [tests] = await pool.query('SELECT test_id FROM tests WHERE test_id = ?', [id]);
        if (tests.length === 0) {
            return res.status(404).json({ message: 'Test not found' });
        }

        // Validate input
        if (!question_text || !opt_a || !opt_b || !opt_c || !opt_d || !correct_option) {
            return res.status(400).json({ message: 'All fields are required: question_text, opt_a, opt_b, opt_c, opt_d, correct_option' });
        }
        if (!['A', 'B', 'C', 'D'].includes(correct_option.toUpperCase())) {
            return res.status(400).json({ message: 'correct_option must be A, B, C, or D' });
        }
        const marksValue = marks && Number.isInteger(marks) && marks > 0 ? marks : 1;

        const [result] = await pool.query(
            `INSERT INTO questions (test_id, question_text, opt_a, opt_b, opt_c, opt_d, correct_option, marks)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, question_text, opt_a, opt_b, opt_c, opt_d, correct_option.toUpperCase(), marksValue]
        );

        res.status(201).json({
            message: 'Question added',
            question: {
                q_id: result.insertId,
                test_id: Number(id),
                question_text,
                opt_a,
                opt_b,
                opt_c,
                opt_d,
                correct_option: correct_option.toUpperCase(),
                marks: marksValue
            }
        });
    } catch (err) {
        console.error('Add question error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// PUT /api/questions/:qid (admin only)
// Body: any subset of { question_text, opt_a, opt_b, opt_c, opt_d, correct_option, marks }
exports.updateQuestion = async (req, res) => {
    try {
        const { qid } = req.params;
        const { question_text, opt_a, opt_b, opt_c, opt_d, correct_option, marks } = req.body;

        // Validate correct_option if provided
        if (correct_option && !['A', 'B', 'C', 'D'].includes(correct_option.toUpperCase())) {
            return res.status(400).json({ message: 'correct_option must be A, B, C, or D' });
        }
        if (marks !== undefined && (!Number.isInteger(marks) || marks < 1)) {
            return res.status(400).json({ message: 'marks must be a positive integer' });
        }

        // Build dynamic update query
        const updates = [];
        const params = [];

        if (question_text !== undefined) { updates.push('question_text = ?'); params.push(question_text); }
        if (opt_a !== undefined) { updates.push('opt_a = ?'); params.push(opt_a); }
        if (opt_b !== undefined) { updates.push('opt_b = ?'); params.push(opt_b); }
        if (opt_c !== undefined) { updates.push('opt_c = ?'); params.push(opt_c); }
        if (opt_d !== undefined) { updates.push('opt_d = ?'); params.push(opt_d); }
        if (correct_option !== undefined) { updates.push('correct_option = ?'); params.push(correct_option.toUpperCase()); }
        if (marks !== undefined) { updates.push('marks = ?'); params.push(marks); }

        if (updates.length === 0) {
            return res.status(400).json({ message: 'No fields to update' });
        }

        params.push(qid);

        const [result] = await pool.query(
            `UPDATE questions SET ${updates.join(', ')} WHERE q_id = ?`,
            params
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Question not found' });
        }

        res.json({ message: 'Question updated' });
    } catch (err) {
        console.error('Update question error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

// DELETE /api/questions/:qid (admin only)
exports.deleteQuestion = async (req, res) => {
    try {
        const { qid } = req.params;

        const [result] = await pool.query('DELETE FROM questions WHERE q_id = ?', [qid]);

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Question not found' });
        }

        res.json({ message: 'Question deleted' });
    } catch (err) {
        console.error('Delete question error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};