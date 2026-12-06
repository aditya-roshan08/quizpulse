// Instructions Page: Shows test rules and "Begin Test" button
import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../api';
import Navbar from '../components/Navbar';
import { AlertCircle, Clock, FileText, Award, CheckCircle, AlertTriangle } from 'lucide-react';

export default function InstructionsPage() {
    const { testId } = useParams();
    const navigate = useNavigate();
    const [user, setUser] = useState(null);
    const [test, setTest] = useState(null);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState({ text: '', type: '' });
    const [agreed, setAgreed] = useState(false);
    const [starting, setStarting] = useState(false);

    // Load user and test instructions on mount
    useEffect(() => {
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
            const parsedUser = JSON.parse(storedUser);
            if (parsedUser.role === 'student') {
                setUser(parsedUser);
                fetchInstructions();
            } else {
                // Admin redirected to admin dashboard
                navigate('/admin');
            }
        } else {
            navigate('/login');
        }
    }, [navigate]);

    const fetchInstructions = async () => {
        try {
            const res = await api.get(`/tests/${testId}/instructions`);
            setTest(res.data.test);
        } catch (err) {
            const msg = err.response?.data?.message || 'Failed to load test instructions';
            setMessage({ text: msg, type: 'error' });
        } finally {
            setLoading(false);
        }
    };

    const showMessage = (text, type) => {
        setMessage({ text, type });
        setTimeout(() => setMessage({ text: '', type: '' }), 4000);
    };

    const handleStartTest = async () => {
        if (!agreed) return;

        setStarting(true);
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
            setStarting(false);
        }
    };

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    if (!user) return <div className="loading"><div className="spinner" /></div>;

    if (loading) {
        return (
            <div className="instructions-page">
                <Navbar onLogout={handleLogout} />
                <main className="instructions-main">
                    <div className="container">
                        <div className="loading" style={{ padding: 'var(--space-10)' }}>
                            <div className="spinner" />
                            <span className="ml-2">Loading instructions...</span>
                        </div>
                    </div>
                </main>
            </div>
        );
    }

    if (!test) {
        return (
            <div className="instructions-page">
                <Navbar onLogout={handleLogout} />
                <main className="instructions-main">
                    <div className="container">
                        <div className="section-empty" role="status">
                            <svg className="section-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                            </svg>
                            <h3 className="section-empty-title">Test not found</h3>
                            <p className="section-empty-text">This test doesn't exist or has no questions.</p>
                            <Link to="/dashboard" className="btn btn-primary mt-4">Back to Dashboard</Link>
                        </div>
                    </div>
                </main>
            </div>
        );
    }

    // Build instruction items based on test settings
    const instructionItems = [
        `This test contains <strong>${test.question_count} questions</strong> with a total of <strong>${test.total_marks} marks</strong>.`,
        `You have <strong>${test.duration_min} minutes</strong> to complete the test. The timer starts when you click "Begin Test" and <strong>cannot be paused</strong> — even if you refresh the page or lose connection.`,
    ];

    if (test.leave_limit === 0) {
        instructionItems.push(
            `If you leave the test page (switch tabs, minimize, or navigate away), you will receive a <strong>warning</strong>. You may return to continue, but repeated leaves are tracked.`
        );
    } else if (test.leave_limit === 1) {
        instructionItems.push(
            `If you leave the test page (switch tabs, minimize, or navigate away) <strong>even once</strong>, your test will be <strong>auto-submitted immediately</strong>. Stay on this page until you finish.`
        );
    } else {
        instructionItems.push(
            `If you leave the test page (switch tabs, minimize, or navigate away) <strong>${test.leave_limit} times</strong>, your test will be <strong>auto-submitted</strong>. You will receive a warning on the first ${test.leave_limit - 1} leaves.`
        );
    }

    if (test.idle_timeout_seconds > 0) {
        const mins = Math.floor(test.idle_timeout_seconds / 60);
        const secs = test.idle_timeout_seconds % 60;
        const idleText = mins > 0
            ? `${mins} minute${mins !== 1 ? 's' : ''}${secs > 0 ? ` ${secs} seconds` : ''}`
            : `${secs} seconds`;
        instructionItems.push(
            `If you are inactive (no mouse movement, typing, or clicks) for <strong>${idleText}</strong>, you will receive a warning. If inactivity continues, your test will be <strong>auto-submitted</strong>.`
        );
    }

    instructionItems.push(
        `All answers are saved automatically as you select them. You can mark questions for review using the "Mark for Review" button.`
    );
    instructionItems.push(
        `When time runs out, your test will be <strong>auto-submitted</strong> and scored immediately. You will see your results on the next page.`
    );

    return (
        <div className="instructions-page">
            {/* Shared Navbar */}
            <Navbar onLogout={handleLogout} />

            {/* Page Content */}
            <main className="instructions-main">
                <div className="container">
                    {/* Toast Message */}
                    {message.text && (
                        <div className={`alert alert-${message.type === 'error' ? 'error' : 'success'} mb-4`} role="alert">
                            {message.text}
                        </div>
                    )}

                    {/* Instructions Card */}
                    <section className="card" aria-labelledby="instructions-heading">
                        <div className="card-header">
                            <div className="flex items-start justify-between gap-4 flex-wrap">
                                <div>
                                    <h2 id="instructions-heading" className="card-title m-0">{test.title}</h2>
                                    <div className="flex items-center gap-2 mt-1">
                                        <span className="badge badge-primary">{test.subject}</span>
                                        <span className="text-sm text-gray-500">{test.duration_min} min</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="card-body">
                            {/* Info Tiles */}
                            <div className="info-tiles" role="list">
                                <div className="info-tile" role="listitem">
                                    <div className="info-tile-icon">
                                        <Clock className="icon-lg" aria-hidden="true" />
                                    </div>
                                    <div className="info-tile-content">
                                        <div className="info-tile-value">{test.duration_min} min</div>
                                        <div className="info-tile-label">Duration</div>
                                    </div>
                                </div>
                                <div className="info-tile" role="listitem">
                                    <div className="info-tile-icon">
                                        <FileText className="icon-lg" aria-hidden="true" />
                                    </div>
                                    <div className="info-tile-content">
                                        <div className="info-tile-value">{test.question_count}</div>
                                        <div className="info-tile-label">Questions</div>
                                    </div>
                                </div>
                                <div className="info-tile" role="listitem">
                                    <div className="info-tile-icon">
                                        <Award className="icon-lg" aria-hidden="true" />
                                    </div>
                                    <div className="info-tile-content">
                                        <div className="info-tile-value">{test.total_marks}</div>
                                        <div className="info-tile-label">Total Marks</div>
                                    </div>
                                </div>
                            </div>

                            {/* Instructions List */}
                            <div className="instructions-list mt-6">
                                <h3 className="text-lg font-semibold text-gray-900 mb-4">Instructions</h3>
                                <ol className="instructions-ol" role="list">
                                    {instructionItems.map((item, index) => (
                                        <li key={index} className="instruction-item">
                                            <div className="instruction-number">{index + 1}.</div>
                                            <div className="instruction-text" dangerouslySetInnerHTML={{ __html: item }} />
                                        </li>
                                    ))}
                                </ol>
                            </div>

                            {/* Checkbox Agreement */}
                            <div className="agreement-checkbox mt-6">
                                <label className="checkbox-label">
                                    <input
                                        type="checkbox"
                                        checked={agreed}
                                        onChange={(e) => setAgreed(e.target.checked)}
                                        className="checkbox-input"
                                        required
                                    />
                                    <span className="checkbox-text">I have read and understood the instructions above</span>
                                </label>
                            </div>
                        </div>
                        <div className="card-footer">
                            <div className="flex items-center justify-between flex-wrap gap-4">
                                <Link to="/dashboard" className="btn btn-secondary">
                                    Back to Dashboard
                                </Link>
                                <button
                                    onClick={handleStartTest}
                                    disabled={!agreed || starting}
                                    className="btn btn-primary btn-lg"
                                    style={{ minWidth: '180px' }}
                                >
                                    {starting ? 'Starting...' : 'Begin Test'}
                                </button>
                            </div>
                        </div>
                    </section>
                </div>
            </main>
        </div>
    );
}