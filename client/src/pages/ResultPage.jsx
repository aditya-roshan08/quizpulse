// Result Page: Shows test result after submission
import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../api';

export default function ResultPage() {
    const { attemptId } = useParams();
    const navigate = useNavigate();

    const [result, setResult] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    useEffect(() => {
        let cancelled = false;
        let retries = 0;
        const maxRetries = 3;
        const retryDelay = 1000; // 1 second

        const fetchResult = async () => {
            try {
                const res = await api.get(`/attempts/${attemptId}/result`);
                if (!cancelled) {
                    setResult(res.data);
                    setLoading(false);
                }
            } catch (err) {
                if (cancelled) return;

                // Retry on "not finished" (400) up to 3 times, 1 second apart
                if (err.response?.status === 400 && retries < maxRetries) {
                    retries++;
                    setTimeout(fetchResult, retryDelay);
                    return;
                }

                // Handle other errors after retries exhausted
                if (err.response?.status === 404) {
                    setError('Attempt not found');
                } else if (err.response?.status === 403) {
                    setError('Not authorized to view this result');
                } else if (err.response?.status === 400) {
                    setError(err.response?.data?.message || 'Attempt not finished yet');
                } else {
                    setError('Failed to load result');
                }
                setLoading(false);
            }
        };

        fetchResult();

        return () => { cancelled = true; };
    }, [attemptId]);

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    if (loading) return <div className="loading">Loading result...</div>;
    if (error) return (
        <div className="dashboard-container">
            <div className="dashboard-card">
                <div className="message error">{error}</div>
                <button onClick={() => navigate('/dashboard')} className="btn-secondary">Back to Dashboard</button>
            </div>
        </div>
    );
    if (!result) return <div className="loading">No result data</div>;

    // Calculate percentage
    const percentage = result.total_marks > 0
        ? Math.round((result.score / result.total_marks) * 100)
        : 0;

    // Determine result color for progress bar (green >= 60, orange 40-59, red < 40)
    let progressColor = 'red';
    if (percentage >= 60) progressColor = 'green';
    else if (percentage >= 40) progressColor = 'orange';

    // Badge color for each question
    const getBadgeColor = (isCorrect, selected) => {
        if (selected === null || selected === undefined) return 'grey';
        return isCorrect ? 'green' : 'red';
    };

    const getBadgeText = (isCorrect, selected) => {
        if (selected === null || selected === undefined) return 'Skipped';
        return isCorrect ? 'Correct' : 'Wrong';
    };

    return (
        <div className="dashboard-container">
            <div className="dashboard-card result-page">
                {/* Header */}
                <div className="dashboard-header">
                    <div>
                        <h2>{result.test_title}</h2>
                    </div>
                    <button onClick={handleLogout} className="btn-secondary">Logout</button>
                </div>

                {/* Score Card with Progress Bar */}
                <div className="result-score-card">
                    <div className="score-circle">
                        <span className="score-value">{result.score}</span>
                        <span className="score-total">/ {result.total_marks}</span>
                    </div>
                    <div className={`score-percentage ${progressColor}`}>
                        {percentage}%
                    </div>
                    <p className="score-label">Your Score</p>

                    {/* Progress Bar */}
                    <div className="progress-bar-container">
                        <div
                            className="progress-bar"
                            style={{ width: `${percentage}%`, backgroundColor: progressColor === 'green' ? '#27ae60' : progressColor === 'orange' ? '#f39c12' : '#e74c3c' }}
                        ></div>
                    </div>
                </div>

                {/* Breakdown */}
                <div className="result-breakdown">
                    <div className="breakdown-item correct">
                        <span className="breakdown-label">Correct</span>
                        <span className="breakdown-value">{result.correct}</span>
                    </div>
                    <div className="breakdown-item wrong">
                        <span className="breakdown-label">Wrong</span>
                        <span className="breakdown-value">{result.wrong}</span>
                    </div>
                    <div className="breakdown-item unanswered">
                        <span className="breakdown-label">Unanswered</span>
                        <span className="breakdown-value">{result.unanswered}</span>
                    </div>
                </div>

                {/* Time info */}
                <div className="result-time">
                    <p><strong>Started:</strong> {new Date(result.start_time).toLocaleString()}</p>
                    <p><strong>Submitted:</strong> {new Date(result.end_time).toLocaleString()}</p>
                    <p><strong>Duration:</strong> {result.duration_min} minutes</p>
                </div>

                {/* Review Section */}
                {result.review && result.review.length > 0 && (
                    <section className="review-section">
                        <h3>Review Answers</h3>
                        {result.review.map((q, index) => {
                            const badgeColor = getBadgeColor(q.is_correct, q.selected_option);
                            const badgeText = getBadgeText(q.is_correct, q.selected_option);
                            const selectedLetter = q.selected_option; // 'A', 'B', 'C', 'D' or null
                            return (
                                <div key={index} className="review-card">
                                    <div className="review-header">
                                        <span className="review-number">Question {index + 1}</span>
                                        <span className={`review-badge ${badgeColor}`}>{badgeText}</span>
                                    </div>
                                    <p className="review-question">{q.question_text}</p>
                                    <div className="review-options">
                                        {['A', 'B', 'C', 'D'].map((opt) => {
                                            const isCorrect = opt === q.correct_option;
                                            const isSelected = opt === selectedLetter;
                                            let optClass = 'review-option';
                                            if (isCorrect) optClass += ' correct';
                                            else if (isSelected) optClass += ' wrong';
                                            else if (!isSelected && selectedLetter === null) optClass += ' not-answered';
                                            return (
                                                <div key={opt} className={optClass}>
                                                    <span className="opt-letter">{opt}.</span>
                                                    <span className="opt-text">{q[`opt_${opt.toLowerCase()}`]}</span>
                                                    {isCorrect && <span className="correct-indicator">✓</span>}
                                                    {isSelected && !isCorrect && <span className="wrong-indicator">✗</span>}
                                                </div>
                                            );
                                        })}
                                    </div>
                                    {selectedLetter === null && (
                                        <p className="not-answered-text">Not answered</p>
                                    )}
                                </div>
                            );
                        })}
                    </section>
                )}

                {/* Back button */}
                <Link to="/dashboard" className="btn-primary" style={{ marginTop: '24px', display: 'inline-block' }}>
                    Back to Dashboard
                </Link>
            </div>
        </div>
    );
}