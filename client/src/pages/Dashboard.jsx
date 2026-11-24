// Student Dashboard: list available tests and start attempts
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api';

export default function Dashboard() {
    const navigate = useNavigate();
    const [user, setUser] = useState(null);
    const [tests, setTests] = useState([]);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState({ text: '', type: '' });
    const [startingTest, setStartingTest] = useState(null); // test_id being started

    // Load user and tests on mount
    useEffect(() => {
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
            const parsedUser = JSON.parse(storedUser);
            if (parsedUser.role === 'student') {
                setUser(parsedUser);
                fetchTests();
            } else {
                // Admin redirected to admin dashboard
                navigate('/admin');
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

    // Start a test attempt
    const handleStartTest = async (testId, questionCount) => {
        if (questionCount === 0) return; // Button disabled for 0 questions

        setStartingTest(testId);
        try {
            const res = await api.post('/attempts/start', { test_id: testId });
            // Store attempt data in sessionStorage for TestPage to read
            sessionStorage.setItem(`attempt_${res.data.attempt_id}`, JSON.stringify(res.data));
            // Navigate to test page with attempt_id
            navigate(`/test/${res.data.attempt_id}`);
        } catch (err) {
            const msg = err.response?.data?.message || 'Failed to start test';
            showMessage(msg, 'error');
        } finally {
            setStartingTest(null);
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
            <div className="dashboard-card">
                {/* Header */}
                <div className="dashboard-header">
                    <div>
                        <h2>Student Dashboard</h2>
                        <p className="welcome">Welcome, <strong>{user.name}</strong>!</p>
                    </div>
                    <button onClick={handleLogout} className="btn-secondary">Logout</button>
                </div>

                {message.text && <div className={`message ${message.type}`}>{message.text}</div>}

                {/* Tests Table */}
                <section className="admin-section">
                    <h3>Available Tests</h3>
                    {loading ? (
                        <p className="loading">Loading tests...</p>
                    ) : tests.length === 0 ? (
                        <p className="empty-state">No tests available at the moment.</p>
                    ) : (
                        <div className="table-wrapper">
                            <table className="tests-table">
                                <thead>
                                    <tr>
                                        <th>Title</th>
                                        <th>Subject</th>
                                        <th>Duration</th>
                                        <th>Questions</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {tests.map((test) => (
                                        <tr key={test.test_id}>
                                            <td>{test.title}</td>
                                            <td>{test.subject}</td>
                                            <td>{test.duration_min} min</td>
                                            <td>{test.question_count || 0}</td>
                                            <td className="actions-cell">
                                                <button
                                                    onClick={() => handleStartTest(test.test_id, test.question_count || 0)}
                                                    disabled={startingTest === test.test_id || (test.question_count || 0) === 0}
                                                    className="btn-primary"
                                                >
                                                    {startingTest === test.test_id ? 'Starting...' : 'Start Test'}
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