// Admin Dashboard: Create tests and manage existing tests
import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../api';

export default function AdminDashboard() {
    const navigate = useNavigate();
    const [user, setUser] = useState(null);
    const [tests, setTests] = useState([]);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState({ text: '', type: '' }); // type: 'success' | 'error'

    // Create test form state
    const [form, setForm] = useState({ title: '', subject: '', duration_min: '' });
    const [submitting, setSubmitting] = useState(false);

    // Delete confirmation state
    const [deleteConfirm, setDeleteConfirm] = useState(null); // test_id to confirm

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
        const duration = Number(form.duration_min);
        if (!Number.isInteger(duration) || duration < 1) {
            return showMessage('Duration must be a positive integer', 'error');
        }

        setSubmitting(true);
        try {
            await api.post('/tests', {
                title: form.title,
                subject: form.subject,
                duration_min: duration
            });
            showMessage('Test created successfully', 'success');
            setForm({ title: '', subject: '', duration_min: '' });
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

    if (!user) return <div className="loading">Loading...</div>;

    return (
        <div className="dashboard-container">
            <div className="dashboard-card admin-dashboard">
                {/* Header */}
                <div className="dashboard-header">
                    <div>
                        <h2>Admin Dashboard</h2>
                        <p className="welcome">Welcome, <strong>{user.name}</strong></p>
                    </div>
                    <button onClick={handleLogout} className="btn-secondary">Logout</button>
                </div>

                {/* Create Test Form */}
                <section className="admin-section">
                    <h3>Create New Test</h3>
                    {message.text && <div className={`message ${message.type}`}>{message.text}</div>}
                    <form onSubmit={handleSubmit} className="create-test-form">
                        <div className="form-row">
                            <div className="form-group">
                                <label htmlFor="title">Test Title</label>
                                <input
                                    type="text"
                                    id="title"
                                    name="title"
                                    value={form.title}
                                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                                    placeholder="e.g., JavaScript Basics"
                                    required
                                />
                            </div>
                            <div className="form-group">
                                <label htmlFor="subject">Subject</label>
                                <input
                                    type="text"
                                    id="subject"
                                    name="subject"
                                    value={form.subject}
                                    onChange={(e) => setForm({ ...form, subject: e.target.value })}
                                    placeholder="e.g., JavaScript"
                                    required
                                />
                            </div>
                            <div className="form-group">
                                <label htmlFor="duration_min">Duration (minutes)</label>
                                <input
                                    type="number"
                                    id="duration_min"
                                    name="duration_min"
                                    value={form.duration_min}
                                    onChange={(e) => setForm({ ...form, duration_min: e.target.value })}
                                    placeholder="30"
                                    min="1"
                                    required
                                />
                            </div>
                        </div>
                        <button type="submit" disabled={submitting} className="btn-primary">
                            {submitting ? 'Creating...' : 'Create Test'}
                        </button>
                    </form>
                </section>

                {/* Tests List */}
                <section className="admin-section">
                    <h3>Existing Tests</h3>
                    {loading ? (
                        <p className="loading">Loading tests...</p>
                    ) : tests.length === 0 ? (
                        <p className="empty-state">No tests created yet. Create your first test above.</p>
                    ) : (
                        <div className="table-wrapper">
                            <table className="tests-table">
                                <thead>
                                    <tr>
                                        <th>Title</th>
                                        <th>Subject</th>
                                        <th>Duration</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {tests.map((test) => (
                                        <tr key={test.test_id}>
                                            <td>{test.title}</td>
                                            <td>{test.subject}</td>
                                            <td>{test.duration_min} min</td>
                                            <td className="actions-cell">
                                                <Link to={`/admin/tests/${test.test_id}`} className="btn-link">
                                                    Manage Questions
                                                </Link>
                                                <button
                                                    onClick={() => handleDelete(test.test_id)}
                                                    className="btn-danger"
                                                    disabled={submitting}
                                                >
                                                    Delete
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}