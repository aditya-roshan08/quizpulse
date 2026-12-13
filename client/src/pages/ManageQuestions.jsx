// Manage Questions: Add/edit/delete questions for a specific test
import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../api';
import Navbar from '../components/Navbar';
import { Edit, Trash2, Save, AlertCircle, Clock } from 'lucide-react';

export default function ManageQuestions() {
    const { id } = useParams(); // test_id from URL
    const navigate = useNavigate();
    const [user, setUser] = useState(null);
    const [test, setTest] = useState(null);
    const [questions, setQuestions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState({ text: '', type: '' });

    // Add/Edit question form state - keep raw typed text as STRING, validate on Save only
    const [form, setForm] = useState({
        question_text: '',
        opt_a: '',
        opt_b: '',
        opt_c: '',
        opt_d: '',
        correct_option: 'A',
        marks: '1'
    });
    const [editingId, setEditingId] = useState(null); // q_id being edited, null = adding new
    const [submitting, setSubmitting] = useState(false);

    // Test rules form state - keep raw typed text as STRING, validate on Save only
    const [rulesForm, setRulesForm] = useState({ leave_limit: '1', idle_timeout_seconds: '120' });
    const [rulesSaving, setRulesSaving] = useState(false);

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
            // Initialize rules form with current values - keep as STRING for typing
            setRulesForm({
                leave_limit: String(res.data.test.leave_limit ?? 1),
                idle_timeout_seconds: String(res.data.test.idle_timeout_seconds ?? 120)
            });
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
        // Keep raw typed text as STRING, validate on Save only
        setForm({ ...form, [name]: value });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        // Convert marks to number for validation (raw input kept as string)
        const marks = Number(form.marks);
        // Validation
        if (!form.question_text || !form.opt_a || !form.opt_b || !form.opt_c || !form.opt_d) {
            return showMessage('All fields are required', 'error');
        }
        if (!['A', 'B', 'C', 'D'].includes(form.correct_option)) {
            return showMessage('Correct option must be A, B, C, or D', 'error');
        }
        if (!Number.isInteger(marks) || marks < 1) {
            return showMessage('Marks must be a positive integer', 'error');
        }

        setSubmitting(true);
        try {
            const payload = { ...form, marks };
            if (editingId) {
                // Update existing question
                await api.put(`/questions/${editingId}`, payload);
                showMessage('Question updated', 'success');
            } else {
                // Add new question
                await api.post(`/tests/${id}/questions`, payload);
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
            marks: String(question.marks)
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
            marks: '1'
        });
    };

    // Test Rules handlers - keep raw typed text as STRING, validate on Save only
    const handleRulesChange = (e) => {
        const { name, value } = e.target;
        setRulesForm({ ...rulesForm, [name]: value });
    };

    const handleRulesSubmit = async (e) => {
        e.preventDefault();
        // Convert to numbers for validation (raw input kept as string)
        const leaveLimit = Number(rulesForm.leave_limit);
        const idleTimeout = Number(rulesForm.idle_timeout_seconds);

        // Validate leave_limit: integer 0-10
        if (!Number.isInteger(leaveLimit) || leaveLimit < 0 || leaveLimit > 10) {
            return showMessage('Leaves before auto-submit must be an integer between 0 and 10', 'error');
        }
        // Validate idle_timeout_seconds: 0 or integer 30-900
        if (!Number.isInteger(idleTimeout) || (idleTimeout !== 0 && (idleTimeout < 30 || idleTimeout > 900))) {
            return showMessage('Inactivity auto-submit must be 0 or an integer between 30 and 900', 'error');
        }

        setRulesSaving(true);
        try {
            await api.put(`/tests/${id}`, {
                leave_limit: leaveLimit,
                idle_timeout_seconds: idleTimeout
            });
            showMessage('Test rules updated', 'success');
            // Update test state to reflect new values
            setTest(prev => prev ? { ...prev, leave_limit: leaveLimit, idle_timeout_seconds: idleTimeout } : null);
        } catch (err) {
            showMessage(err.response?.data?.message || 'Failed to update test rules', 'error');
        } finally {
            setRulesSaving(false);
        }
    };

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    if (!user) return <div className="loading"><div className="spinner" /></div>;

    // Leave limit options
    const leaveLimitOptions = [
        { value: 1, label: '1 — Submit immediately (default)' },
        { value: 2, label: '2 — Submit on 2nd leave' },
        { value: 3, label: '3 — Submit on 3rd leave' },
        { value: 0, label: '0 — Warn only (no auto-submit)' },
    ];

    return (
        <div className="manage-questions-page">
            {/* Shared Navbar */}
            <Navbar onLogout={handleLogout} />

            <main className="manage-questions-main">
                <div className="container">
                    <div className="manage-questions-content">
                        {/* Toast Message */}
                        {message.text && (
                            <div className={`alert alert-${message.type === 'error' ? 'error' : 'success'}`} role="alert">
                                {message.text}
                            </div>
                        )}

                        {/* Back link + Test Title + Subject Badge */}
                        <header className="manage-questions-header">
                            <Link to="/admin" className="btn btn-link back-link">
                                ← Back to Dashboard
                            </Link>
                            {test && (
                                <div className="flex items-center gap-3 flex-wrap">
                                    <h2 className="text-xl font-bold text-gray-900 m-0">{test.title}</h2>
                                    <span className="badge badge-primary">{test.subject}</span>
                                    <span className="text-sm text-gray-500">{test.duration_min} min</span>
                                </div>
                            )}
                        </header>

                        {/* Test Rules Card */}
                        {test && (
                            <section className="card" aria-labelledby="test-rules-heading">
                                <div className="card-header">
                                    <h3 id="test-rules-heading" className="card-title">Test Rules</h3>
                                </div>
                                <div className="card-body">
                                    <form onSubmit={handleRulesSubmit} className="test-rules-form">
                                        <div className="form-row">
                                            <div className="form-group">
                                                <label htmlFor="leave_limit" className="label">Leaves before auto-submit</label>
                                                <select
                                                    id="leave_limit"
                                                    name="leave_limit"
                                                    value={rulesForm.leave_limit}
                                                    onChange={handleRulesChange}
                                                    className="input"
                                                >
                                                    {leaveLimitOptions.map((opt) => (
                                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div className="form-group">
                                                <label htmlFor="idle_timeout_seconds" className="label">
                                                    Inactivity auto-submit (seconds, 0=off)
                                                    <span className="text-xs text-gray-500 ml-2">(30 to 900, default 120)</span>
                                                </label>
                                                <input
                                                    type="text"
                                                    inputMode="numeric"
                                                    pattern="[0-9]*"
                                                    id="idle_timeout_seconds"
                                                    name="idle_timeout_seconds"
                                                    value={rulesForm.idle_timeout_seconds}
                                                    onChange={handleRulesChange}
                                                    className="input"
                                                />
                                            </div>
                                        </div>
                                        <button type="submit" disabled={rulesSaving} className="btn btn-primary">
                                            <Save className="icon-sm" aria-hidden="true" />
                                            {rulesSaving ? 'Saving...' : 'Save Rules'}
                                        </button>
                                    </form>
                                </div>
                            </section>
                        )}

                        {/* Add/Edit Question Form */}
                        <section className="card" aria-labelledby="question-form-heading" id="question-form">
                            <div className="card-header">
                                <h3 id="question-form-heading" className="card-title">
                                    {editingId ? 'Edit Question' : 'Add New Question'}
                                </h3>
                            </div>
                            <div className="card-body">
                                <form onSubmit={handleSubmit} className="question-form">
                                    <div className="form-group full-width">
                                        <label htmlFor="question_text" className="label">Question Text</label>
                                        <textarea
                                            id="question_text"
                                            name="question_text"
                                            value={form.question_text}
                                            onChange={handleChange}
                                            placeholder="Enter the question..."
                                            rows="3"
                                            required
                                            className="input"
                                            style={{ minHeight: '60px' }}
                                        />
                                    </div>

                                    {/* Options in 2x2 grid at desktop, stacked at mobile */}
                                    <div className="form-row options-grid">
                                        <div className="form-group">
                                            <label htmlFor="opt_a" className="label">
                                                <span className="option-letter-circle">A</span> Option A
                                            </label>
                                            <input
                                                type="text"
                                                id="opt_a"
                                                name="opt_a"
                                                value={form.opt_a}
                                                onChange={handleChange}
                                                placeholder="Option A"
                                                required
                                                className="input"
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label htmlFor="opt_b" className="label">
                                                <span className="option-letter-circle">B</span> Option B
                                            </label>
                                            <input
                                                type="text"
                                                id="opt_b"
                                                name="opt_b"
                                                value={form.opt_b}
                                                onChange={handleChange}
                                                placeholder="Option B"
                                                required
                                                className="input"
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label htmlFor="opt_c" className="label">
                                                <span className="option-letter-circle">C</span> Option C
                                            </label>
                                            <input
                                                type="text"
                                                id="opt_c"
                                                name="opt_c"
                                                value={form.opt_c}
                                                onChange={handleChange}
                                                placeholder="Option C"
                                                required
                                                className="input"
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label htmlFor="opt_d" className="label">
                                                <span className="option-letter-circle">D</span> Option D
                                            </label>
                                            <input
                                                type="text"
                                                id="opt_d"
                                                name="opt_d"
                                                value={form.opt_d}
                                                onChange={handleChange}
                                                placeholder="Option D"
                                                required
                                                className="input"
                                            />
                                        </div>
                                    </div>

                                    <div className="form-row">
                                        <div className="form-group">
                                            <label htmlFor="correct_option" className="label">Correct Option</label>
                                            <select
                                                id="correct_option"
                                                name="correct_option"
                                                value={form.correct_option}
                                                onChange={handleChange}
                                                required
                                                className="input"
                                            >
                                                <option value="A">A</option>
                                                <option value="B">B</option>
                                                <option value="C">C</option>
                                                <option value="D">D</option>
                                            </select>
                                        </div>
                                        <div className="form-group">
                                            <label htmlFor="marks" className="label">Marks</label>
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                pattern="[0-9]*"
                                                id="marks"
                                                name="marks"
                                                value={form.marks}
                                                onChange={handleChange}
                                                required
                                                className="input"
                                            />
                                        </div>
                                    </div>

                                    <div className="form-actions">
                                        <button type="submit" disabled={submitting} className="btn btn-primary">
                                            {submitting ? 'Saving...' : (editingId ? 'Update Question' : 'Add Question')}
                                        </button>
                                        {editingId && (
                                            <button type="button" onClick={resetForm} className="btn btn-secondary">
                                                Cancel Edit
                                            </button>
                                        )}
                                    </div>
                                </form>
                            </div>
                        </section>

                        {/* Questions List */}
                        <section className="card" aria-labelledby="questions-heading">
                            <div className="card-header">
                                <h3 id="questions-heading" className="card-title">Questions ({questions.length})</h3>
                            </div>
                            <div className="card-body">
                                {loading ? (
                                    <div className="loading"><div className="spinner" /><span className="ml-2">Loading questions...</span></div>
                                ) : questions.length === 0 ? (
                                    <div className="section-empty" role="status">
                                        <svg className="section-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                                            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                                            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                                        </svg>
                                        <h4 className="section-empty-title">No questions yet</h4>
                                        <p className="section-empty-text">Add your first question using the form above.</p>
                                    </div>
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
                                                            <span className="option-letter">{opt}.</span>
                                                            <span className="option-text">{q[`opt_${opt.toLowerCase()}`]}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                                <div className="question-actions">
                                                    <button
                                                        onClick={() => startEdit(q)}
                                                        className="btn btn-secondary btn-sm btn-link"
                                                    >
                                                        <Edit className="icon-sm mr-1" aria-hidden="true" />
                                                        Edit
                                                    </button>
                                                    <button
                                                        onClick={() => handleDelete(q.q_id)}
                                                        className="btn btn-danger btn-sm"
                                                        disabled={submitting}
                                                    >
                                                        <Trash2 className="icon-sm mr-1" aria-hidden="true" />
                                                        Delete
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </section>
                    </div>
                </div>
            </main>
        </div>
    );
}