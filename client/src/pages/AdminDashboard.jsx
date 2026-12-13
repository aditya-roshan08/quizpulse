// Admin Dashboard: Create tests and manage existing tests
import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../api';
import Navbar from '../components/Navbar';
import { Plus, Trash2, FileText } from 'lucide-react';

export default function AdminDashboard() {
    const navigate = useNavigate();
    const [user, setUser] = useState(null);
    const [tests, setTests] = useState([]);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState({ text: '', type: '' }); // type: 'success' | 'error'

    // Create test form state - keep raw typed text as STRING, validate on Save only
    const [form, setForm] = useState({
        title: '',
        subject: '',
        duration_min: '',
        leave_limit: '1',
        idle_timeout_seconds: '120'
    });
    const [submitting, setSubmitting] = useState(false);

    // Load user and tests on mount
    useEffect(() => {
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
            const parsedUser = JSON.parse(storedUser);
            if (parsedUser.role === 'admin') {
                setUser(parsedUser);
                fetchTests();
            } else {
                navigate('/dashboard');
            }
        } else {
            navigate('/login');
        }
    }, [navigate]);

    const fetchTests = async () => {
        try {
            const res = await api.get('/tests');
            setTests(res.data.tests || []);
        } catch (err) {
            setMessage({ text: 'Failed to load tests', type: 'error' });
        } finally {
            setLoading(false);
        }
    };

    const showMessage = (text, type) => {
        setMessage({ text, type });
        setTimeout(() => setMessage({ text: '', type: '' }), 4000);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!form.title || !form.subject || !form.duration_min) {
            return showMessage('All fields are required', 'error');
        }
        // Convert to numbers for validation (raw input kept as string)
        const duration = Number(form.duration_min);
        const leaveLimit = Number(form.leave_limit);
        const idleTimeout = Number(form.idle_timeout_seconds);

        if (!Number.isInteger(duration) || duration < 1) {
            return showMessage('Duration must be a positive integer', 'error');
        }
        // Validate leave_limit: integer 0-10
        if (!Number.isInteger(leaveLimit) || leaveLimit < 0 || leaveLimit > 10) {
            return showMessage('Leaves before auto-submit must be an integer between 0 and 10', 'error');
        }
        // Validate idle_timeout_seconds: 0 or integer 30-900
        if (!Number.isInteger(idleTimeout) || (idleTimeout !== 0 && (idleTimeout < 30 || idleTimeout > 900))) {
            return showMessage('Inactivity auto-submit must be 0 or an integer between 30 and 900', 'error');
        }

        setSubmitting(true);
        try {
            await api.post('/tests', {
                title: form.title,
                subject: form.subject,
                duration_min: duration,
                leave_limit: leaveLimit,
                idle_timeout_seconds: idleTimeout
            });
            showMessage('Test created successfully', 'success');
            setForm({ title: '', subject: '', duration_min: '', leave_limit: '1', idle_timeout_seconds: '120' });
            fetchTests();
        } catch (err) {
            showMessage(err.response?.data?.message || 'Failed to create test', 'error');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async (testId) => {
        if (!window.confirm('Are you sure you want to delete this test? This will also delete all its questions.')) {
            return;
        }
        try {
            await api.delete(`/tests/${testId}`);
            showMessage('Test deleted', 'success');
            fetchTests();
        } catch (err) {
            showMessage(err.response?.data?.message || 'Failed to delete test', 'error');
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
        <div className="admin-dashboard-page">
            {/* Shared Navbar */}
            <Navbar onLogout={handleLogout} />

            {/* Page Header - left-aligned, uses .container for consistent width */}
            <header className="dashboard-header">
                <div className="container">
                    <div className="dashboard-greeting">
                        <h1>Admin Dashboard</h1>
                        <p>Create and manage tests and questions.</p>
                    </div>
                </div>
            </header>

            <main className="admin-dashboard-main">
                <div className="container">
                    <div className="admin-dashboard-content">
                        {/* Toast Message */}
                        {message.text && (
                            <div className={`alert alert-${message.type === 'error' ? 'error' : 'success'}`} role="alert">
                                {message.text}
                            </div>
                        )}

                        {/* Create Test Form */}
                        <section className="card" aria-labelledby="create-test-heading">
                            <div className="card-header">
                                <h3 id="create-test-heading" className="card-title">Create New Test</h3>
                            </div>
                            <div className="card-body">
                                <form onSubmit={handleSubmit} className="create-test-form">
                                    <div className="form-row">
                                        <div className="form-group">
                                            <label htmlFor="title" className="label">Test Title</label>
                                            <input
                                                type="text"
                                                id="title"
                                                name="title"
                                                value={form.title}
                                                onChange={(e) => setForm({ ...form, title: e.target.value })}
                                                placeholder="e.g., JavaScript Basics"
                                                required
                                                className="input"
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label htmlFor="subject" className="label">Subject</label>
                                            <input
                                                type="text"
                                                id="subject"
                                                name="subject"
                                                value={form.subject}
                                                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                                                placeholder="e.g., JavaScript"
                                                required
                                                className="input"
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label htmlFor="duration_min" className="label">Duration (minutes)</label>
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                pattern="[0-9]*"
                                                id="duration_min"
                                                name="duration_min"
                                                value={form.duration_min}
                                                onChange={(e) => setForm({ ...form, duration_min: e.target.value })}
                                                placeholder="30"
                                                required
                                                className="input"
                                            />
                                        </div>
                                    </div>
                                    <div className="form-row">
                                        <div className="form-group">
                                            <label htmlFor="leave_limit" className="label">Leaves before auto-submit</label>
                                            <select
                                                id="leave_limit"
                                                name="leave_limit"
                                                value={form.leave_limit}
                                                onChange={(e) => setForm({ ...form, leave_limit: Number(e.target.value) })}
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
                                                value={form.idle_timeout_seconds}
                                                onChange={(e) => setForm({ ...form, idle_timeout_seconds: e.target.value })}
                                                className="input"
                                            />
                                        </div>
                                    </div>
                                    <button type="submit" disabled={submitting} className="btn btn-primary">
                                        <Plus className="icon-sm" aria-hidden="true" />
                                        {submitting ? 'Creating...' : 'Create Test'}
                                    </button>
                                </form>
                            </div>
                        </section>

                        {/* Tests List */}
                        <section className="card" aria-labelledby="tests-heading">
                            <div className="card-header">
                                <h3 id="tests-heading" className="card-title">Existing Tests</h3>
                            </div>
                            <div className="card-body">
                                {loading ? (
                                    <div className="loading"><div className="spinner" /><span className="ml-2">Loading tests...</span></div>
                                ) : tests.length === 0 ? (
                                    <div className="section-empty" role="status">
                                        <svg className="section-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                                            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                                            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                                        </svg>
                                        <h4 className="section-empty-title">No tests created yet</h4>
                                        <p className="section-empty-text">Create your first test using the form above.</p>
                                    </div>
                                ) : (
                                    <div className="table-wrapper">
                                        <table className="table" role="table">
                                            <thead>
                                                <tr>
                                                    <th scope="col">Title</th>
                                                    <th scope="col">Subject</th>
                                                    <th scope="col">Duration</th>
                                                    <th scope="col">Leave Limit</th>
                                                    <th scope="col">Idle Timeout</th>
                                                    <th scope="col">Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {tests.map((test) => (
                                                    <tr key={test.test_id}>
                                                        <td>
                                                            <span className="font-medium">{test.title}</span>
                                                        </td>
                                                        <td>
                                                            <span className="badge badge-primary">{test.subject}</span>
                                                        </td>
                                                        <td>{test.duration_min} min</td>
                                                        <td>
                                                            <span className="badge badge-neutral">
                                                                {test.leave_limit === 0 ? 'Warn only' : `Leave limit ${test.leave_limit}`}
                                                            </span>
                                                        </td>
                                                        <td>
                                                            <span className="badge badge-neutral">
                                                                {test.idle_timeout_seconds === 0 ? 'Off' : `Idle ${test.idle_timeout_seconds}s`}
                                                            </span>
                                                        </td>
                                                        <td className="actions-cell">
                                                            <Link to={`/admin/tests/${test.test_id}`} className="btn btn-secondary btn-sm">
                                                                <FileText className="icon-sm mr-1" aria-hidden="true" />
                                                                Manage Questions
                                                            </Link>
                                                            <button
                                                                onClick={() => handleDelete(test.test_id)}
                                                                className="btn btn-danger btn-sm"
                                                                disabled={submitting}
                                                            >
                                                                <Trash2 className="icon-sm mr-1" aria-hidden="true" />
                                                                Delete
                                                            </button>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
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