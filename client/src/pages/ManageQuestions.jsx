// Manage Questions: Add/edit/delete questions for a specific test
import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../api';

export default function ManageQuestions() {
    const { id } = useParams(); // test_id from URL
    const navigate = useNavigate();
    const [user, setUser] = useState(null);
    const [test, setTest] = useState(null);
    const [questions, setQuestions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState({ text: '', type: '' });

    // Add/Edit question form state
    const [form, setForm] = useState({
        question_text: '',
        opt_a: '',
        opt_b: '',
        opt_c: '',
        opt_d: '',
        correct_option: 'A',
        marks: 1
    });
    const [editingId, setEditingId] = useState(null); // q_id being edited, null = adding new
    const [submitting, setSubmitting] = useState(false);

    // Delete confirmation
    const [deleteConfirm, setDeleteConfirm] = useState(null);

    // Load user, test, and questions on mount
    useEffect(() => {
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
            const parsedUser = JSON.parse(storedUser);
            if (parsedUser.role === 'admin') {
                setUser(parsedUser);
                fetchTestAndQuestions();
            } else {
                navigate('/dashboard');
            }
        } else {
            navigate('/login');
        }
    }, [navigate]);

    const fetchTestAndQuestions = async () => {
        try {
            // Get test with questions (admin route returns correct_option)
            const res = await api.get(`/tests/${id}`);
            setTest(res.data.test);
            setQuestions(res.data.questions || []);
        } catch (err) {
            setMessage({ text: err.response?.data?.message || 'Failed to load test', type: 'error' });
        } finally {
            setLoading(false);
        }
    };

    const showMessage = (text, type) => {
        setMessage({ text, type });
        setTimeout(() => setMessage({ text: '', type: '' }), 4000);
    };

    const handleChange = (e) => {
        const { name, value } = e.target;
        setForm({ ...form, [name]: name === 'marks' ? Number(value) : value });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        // Validation
        if (!form.question_text || !form.opt_a || !form.opt_b || !form.opt_c || !form.opt_d) {
            return showMessage('All fields are required', 'error');
        }
        if (!['A', 'B', 'C', 'D'].includes(form.correct_option)) {
            return showMessage('Correct option must be A, B, C, or D', 'error');
        }
        if (!Number.isInteger(form.marks) || form.marks < 1) {
            return showMessage('Marks must be a positive integer', 'error');
        }

        setSubmitting(true);
        try {
            if (editingId) {
                // Update existing question
                await api.put(`/questions/${editingId}`, form);
                showMessage('Question updated', 'success');
            } else {
                // Add new question
                await api.post(`/tests/${id}/questions`, form);
                showMessage('Question added', 'success');
            }
            resetForm();
            fetchTestAndQuestions();
        } catch (err) {
            showMessage(err.response?.data?.message || 'Failed to save question', 'error');
        } finally {
            setSubmitting(false);
        }
    };

    const startEdit = (question) => {
        setEditingId(question.q_id);
        setForm({
            question_text: question.question_text,
            opt_a: question.opt_a,
            opt_b: question.opt_b,
            opt_c: question.opt_c,
            opt_d: question.opt_d,
            correct_option: question.correct_option,
            marks: question.marks
        });
        // Scroll to form
        document.getElementById('question-form')?.scrollIntoView({ behavior: 'smooth' });
    };

    const handleDelete = async (qid) => {
        if (!window.confirm('Are you sure you want to delete this question?')) {
            return;
        }
        try {
            await api.delete(`/questions/${qid}`);
            showMessage('Question deleted', 'success');
            fetchTestAndQuestions();
        } catch (err) {
            showMessage(err.response?.data?.message || 'Failed to delete question', 'error');
        }
    };

    const resetForm = () => {
        setEditingId(null);
        setForm({
            question_text: '',
            opt_a: '',
            opt_b: '',
            opt_c: '',
            opt_d: '',
            correct_option: 'A',
            marks: 1
        });
    };

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    if (!user) return <div className="loading">Loading...</div>;

    return (
        <div className="dashboard-container">
            <div className="dashboard-card admin-dashboard">
                {/* Header */}
                <div className="dashboard-header">
                    <div>
                        <Link to="/admin" className="btn-link back-link">← Back to Dashboard</Link>
                        {test && <h2 style={{ marginTop: '8px' }}>{test.title}</h2>}
                    </div>
                    <button onClick={handleLogout} className="btn-secondary">Logout</button>
                </div>

                {message.text && <div className={`message ${message.type}`}>{message.text}</div>}

                {/* Question Form */}
                <section className="admin-section" id="question-form">
                    <h3>{editingId ? 'Edit Question' : 'Add New Question'}</h3>
                    <form onSubmit={handleSubmit} className="question-form">
                        <div className="form-group full-width">
                            <label htmlFor="question_text">Question Text</label>
                            <textarea
                                id="question_text"
                                name="question_text"
                                value={form.question_text}
                                onChange={handleChange}
                                placeholder="Enter the question..."
                                rows="3"
                                required
                            />
                        </div>

                        <div className="form-row">
                            <div className="form-group">
                                <label htmlFor="opt_a">Option A</label>
                                <input
                                    type="text"
                                    id="opt_a"
                                    name="opt_a"
                                    value={form.opt_a}
                                    onChange={handleChange}
                                    placeholder="Option A"
                                    required
                                />
                            </div>
                            <div className="form-group">
                                <label htmlFor="opt_b">Option B</label>
                                <input
                                    type="text"
                                    id="opt_b"
                                    name="opt_b"
                                    value={form.opt_b}
                                    onChange={handleChange}
                                    placeholder="Option B"
                                    required
                                />
                            </div>
                        </div>

                        <div className="form-row">
                            <div className="form-group">
                                <label htmlFor="opt_c">Option C</label>
                                <input
                                    type="text"
                                    id="opt_c"
                                    name="opt_c"
                                    value={form.opt_c}
                                    onChange={handleChange}
                                    placeholder="Option C"
                                    required
                                />
                            </div>
                            <div className="form-group">
                                <label htmlFor="opt_d">Option D</label>
                                <input
                                    type="text"
                                    id="opt_d"
                                    name="opt_d"
                                    value={form.opt_d}
                                    onChange={handleChange}
                                    placeholder="Option D"
                                    required
                                />
                            </div>
                        </div>

                        <div className="form-row">
                            <div className="form-group">
                                <label htmlFor="correct_option">Correct Option</label>
                                <select
                                    id="correct_option"
                                    name="correct_option"
                                    value={form.correct_option}
                                    onChange={handleChange}
                                    required
                                >
                                    <option value="A">A</option>
                                    <option value="B">B</option>
                                    <option value="C">C</option>
                                    <option value="D">D</option>
                                </select>
                            </div>
                            <div className="form-group">
                                <label htmlFor="marks">Marks</label>
                                <input
                                    type="number"
                                    id="marks"
                                    name="marks"
                                    value={form.marks}
                                    onChange={handleChange}
                                    min="1"
                                    required
                                />
                            </div>
                        </div>

                        <div className="form-actions">
                            <button type="submit" disabled={submitting} className="btn-primary">
                                {submitting ? 'Saving...' : (editingId ? 'Update Question' : 'Add Question')}
                            </button>
                            {editingId && (
                                <button type="button" onClick={resetForm} className="btn-secondary">
                                    Cancel Edit
                                </button>
                            )}
                        </div>
                    </form>
                </section>

                {/* Questions List */}
                <section className="admin-section">
                    <h3>Questions ({questions.length})</h3>
                    {loading ? (
                        <p className="loading">Loading questions...</p>
                    ) : questions.length === 0 ? (
                        <p className="empty-state">No questions yet. Add your first question above.</p>
                    ) : (
                        <div className="questions-list">
                            {questions.map((q, index) => (
                                <div key={q.q_id} className="question-card">
                                    <div className="question-header">
                                        <span className="question-number">Q{index + 1}</span>
                                        <span className="question-marks">{q.marks} mark{q.marks > 1 ? 's' : ''}</span>
                                    </div>
                                    <p className="question-text">{q.question_text}</p>
                                    <div className="options-grid">
                                        {['A', 'B', 'C', 'D'].map((opt) => (
                                            <div
                                                key={opt}
                                                className={`option-item ${q.correct_option === opt ? 'correct' : ''}`}
                                            >
                                                <strong>{opt}.</strong> {q[`opt_${opt.toLowerCase()}`]}
                                            </div>
                                        ))}
                                    </div>
                                    <div className="question-actions">
                                        <button onClick={() => startEdit(q)} className="btn-link">Edit</button>
                                        <button onClick={() => handleDelete(q.q_id)} className="btn-danger">Delete</button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}