// Student Dashboard: list available tests, start attempts, and show attempt history
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import Navbar from '../components/Navbar';
import { BookOpen, Clock, Award, FileText, ChevronDown, ChevronUp, Trophy } from 'lucide-react';

export default function Dashboard() {
    const navigate = useNavigate();
    const [user, setUser] = useState(null);
    const [tests, setTests] = useState([]);
    const [attempts, setAttempts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState({ text: '', type: '' });
    const [startingTest, setStartingTest] = useState(null); // test_id being started
    const [showAllAttempts, setShowAllAttempts] = useState(false); // toggle for attempt history

    // Load user, tests, and attempts on mount
    useEffect(() => {
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
            const parsedUser = JSON.parse(storedUser);
            if (parsedUser.role === 'student') {
                setUser(parsedUser);
                fetchTests();
                fetchAttempts();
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

    const fetchAttempts = async () => {
        try {
            const res = await api.get('/attempts/my');
            setAttempts(res.data || []);
        } catch (err) {
            console.error('Failed to load attempts:', err);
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

    // View result page for an attempt
    const handleViewResult = (attemptId) => {
        navigate(`/result/${attemptId}`);
    };

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    if (!user) return <div className="loading"><div className="spinner" /></div>;

    // Helper: pluralize "question"
    const pluralizeQuestions = (count) => `${count} question${count !== 1 ? 's' : ''}`;

    // Helper: format score without unnecessary decimals
    const formatScore = (score) => {
        const num = Number(score);
        return Number.isInteger(num) ? String(num) : num.toString();
    };

    // Compute stats from existing data
    // Tests Available: only count tests with at least 1 question
    const testsAvailable = tests.filter(t => (t.question_count || 0) > 0).length;
    const attemptsTaken = attempts.length;
    const bestScore = attempts.length > 0
        ? Math.max(...attempts.map(a => a.percentage || 0))
        : 0;

    // Determine percentage badge class
    const getPercentageBadgeClass = (percentage) => {
        if (percentage >= 60) return 'success';
        if (percentage >= 40) return 'warning';
        return 'danger';
    };

    // Attempts to display: newest first, limit to 5 unless expanded
    const sortedAttempts = [...attempts].sort((a, b) =>
        new Date(b.end_time) - new Date(a.end_time)
    );
    const displayAttempts = showAllAttempts ? sortedAttempts : sortedAttempts.slice(0, 5);
    const hiddenCount = sortedAttempts.length - displayAttempts.length;

    return (
        <div className="dashboard-page">
            {/* Shared Navbar */}
            <Navbar onLogout={handleLogout} />

            {/* Page Header - left-aligned, uses .container for consistent width */}
            <header className="dashboard-header">
                <div className="container">
                    <div className="dashboard-greeting">
                        <h1>Welcome back, {user.name}</h1>
                        <p>Ready to practice? Pick a test below to get started.</p>
                    </div>
                </div>
            </header>

            {/* Main Content - uses .container for consistent width with header and cards */}
            <main className="dashboard-main">
                <div className="container">
                {/* Toast Message */}
                {message.text && (
                    <div className={`alert alert-${message.type === 'error' ? 'error' : 'success'} mb-4`} role="alert">
                        {message.text}
                    </div>
                )}

                {/* Stat Cards Row */}
                <section className="dashboard-section" aria-labelledby="stats-heading">
                    <h2 id="stats-heading" className="sr-only">Statistics</h2>
                    <div className="stat-cards">
                        <article className="stat-card">
                            <div className="stat-card-icon primary">
                                <BookOpen className="icon-lg" aria-hidden="true" />
                            </div>
                            <div className="stat-card-content">
                                <div className="stat-card-value">{testsAvailable}</div>
                                <div className="stat-card-label">Tests Available</div>
                            </div>
                        </article>
                        <article className="stat-card">
                            <div className="stat-card-icon success">
                                <FileText className="icon-lg" aria-hidden="true" />
                            </div>
                            <div className="stat-card-content">
                                <div className="stat-card-value">{attemptsTaken}</div>
                                <div className="stat-card-label">Attempts Taken</div>
                            </div>
                        </article>
                        <article className="stat-card">
                            <div className="stat-card-icon warning">
                                <Award className="icon-lg" aria-hidden="true" />
                            </div>
                            <div className="stat-card-content">
                                <div className="stat-card-value">{bestScore}%</div>
                                <div className="stat-card-label">Best Score</div>
                            </div>
                        </article>
                    </div>
                </section>

                {/* Available Tests Grid */}
                <section className="dashboard-section" aria-labelledby="tests-heading">
                    <div className="dashboard-section-header">
                        <h2 id="tests-heading" className="dashboard-section-title">Available Tests</h2>
                    </div>

                    {loading ? (
                        <div className="loading">
                            <div className="spinner" />
                            <span className="ml-2">Loading tests...</span>
                        </div>
                    ) : tests.length === 0 ? (
                        <div className="section-empty" role="status">
                            <svg className="section-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                            </svg>
                            <h3 className="section-empty-title">No tests available</h3>
                            <p className="section-empty-text">Check back later — new tests will appear here when your teacher creates them.</p>
                        </div>
                    ) : (
                        <div className="tests-grid" role="list">
                            {tests.map((test) => {
                                const qCount = test.question_count || 0;
                                const hasQuestions = qCount > 0;
                                return (
                                    <article key={test.test_id} className="test-card" role="listitem">
                                        <div className="test-card-header">
                                            <h3 className="test-card-title">{test.title}</h3>
                                            <span className="badge badge-primary test-card-subject">{test.subject}</span>
                                        </div>
                                        <div className="test-card-body">
                                            <div className="test-card-meta">
                                                <span className="test-card-meta-item">
                                                    <Clock className="test-card-meta-icon" aria-hidden="true" />
                                                    <span>{test.duration_min} min</span>
                                                </span>
                                                <span className="test-card-meta-item">
                                                    <FileText className="test-card-meta-icon" aria-hidden="true" />
                                                    <span>{pluralizeQuestions(qCount)}</span>
                                                </span>
                                            </div>
                                        </div>
                                        <div className="test-card-footer">
                                            <div className="test-card-actions">
                                                {hasQuestions ? (
                                                    <button
                                                        onClick={() => handleStartTest(test.test_id, qCount)}
                                                        disabled={startingTest === test.test_id}
                                                        className="btn btn-primary"
                                                    >
                                                        {startingTest === test.test_id ? 'Starting...' : 'Start Test'}
                                                    </button>
                                                ) : (
                                                    // Single disabled button for 0 questions
                                                    <button className="btn btn-secondary" disabled>
                                                        No questions yet
                                                    </button>
                                                )}
                                                {/* Leaderboard button - secondary style with trophy icon */}
                                                <button
                                                    onClick={() => navigate(`/leaderboard/${test.test_id}`)}
                                                    className="btn btn-secondary"
                                                    aria-label={`View leaderboard for ${test.title}`}
                                                >
                                                    <Trophy className="icon-sm mr-1" aria-hidden="true" />
                                                    Leaderboard
                                                </button>
                                            </div>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    )}
                </section>

                {/* My Attempts Table */}
                <section className="dashboard-section" aria-labelledby="attempts-heading">
                    <div className="dashboard-section-header">
                        <h2 id="attempts-heading" className="dashboard-section-title">My Attempts</h2>
                    </div>

                    {attempts.length === 0 ? (
                        <div className="section-empty" role="status">
                            <svg className="section-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                                <circle cx="12" cy="12" r="10" />
                                <path d="M12 6v6l4 2" />
                            </svg>
                            <h3 className="section-empty-title">No attempts yet</h3>
                            <p className="section-empty-text">Take a test above to see your attempt history here.</p>
                        </div>
                    ) : (
                        <>
                            <div className="attempts-table-container">
                                <table className="attempts-table" role="table">
                                    <thead>
                                        <tr>
                                            <th scope="col">Test</th>
                                            <th scope="col">Subject</th>
                                            <th scope="col">Score</th>
                                            <th scope="col">Percentage</th>
                                            <th scope="col">Date</th>
                                            <th scope="col">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {displayAttempts.map((attempt) => (
                                            <tr key={attempt.attempt_id}>
                                                <td>
                                                    <div className="attempt-test-title">{attempt.test_title}</div>
                                                </td>
                                                <td>
                                                    <span className="attempt-subject">{attempt.subject}</span>
                                                </td>
                                                <td>
                                                    <span className="attempt-score">
                                                        {formatScore(attempt.score)} / {formatScore(attempt.total_marks)}
                                                    </span>
                                                </td>
                                                <td>
                                                    <span className={`percentage-badge ${getPercentageBadgeClass(attempt.percentage)}`}>
                                                        {attempt.percentage}%
                                                    </span>
                                                </td>
                                                <td>
                                                    <span className="attempt-date">{new Date(attempt.end_time).toLocaleDateString()}</span>
                                                </td>
                                                <td className="attempt-actions">
                                                    <button
                                                        onClick={() => handleViewResult(attempt.attempt_id)}
                                                        className="btn btn-secondary btn-sm"
                                                    >
                                                        View
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            {/* Show all / Show less toggle - centered under table */}
                            {sortedAttempts.length > 5 && (
                                <div className="attempts-toggle">
                                    <button
                                        onClick={() => setShowAllAttempts(!showAllAttempts)}
                                        className="btn btn-secondary btn-sm"
                                        aria-expanded={showAllAttempts}
                                    >
                                        {showAllAttempts ? (
                                            <>
                                                <ChevronUp className="icon-sm mr-2" aria-hidden="true" />
                                                Show less
                                            </>
                                        ) : (
                                            <>
                                                Show all ({sortedAttempts.length})
                                                <ChevronDown className="icon-sm ml-2" aria-hidden="true" />
                                            </>
                                        )}
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </section>
                </div>
            </main>
        </div>
    );
}