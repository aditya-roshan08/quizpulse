// Manage Questions: Add/edit/delete questions for a specific test
import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../api';
import Navbar from '../components/Navbar';
import { Edit, Trash2 } from 'lucide-react';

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

    if (!user) return <div className="loading"><div className="spinner" /></div>;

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
                                                type="number"
                                                id="marks"
                                                name="marks"
                                                value={form.marks}
                                                onChange={handleChange}
                                                min="1"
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