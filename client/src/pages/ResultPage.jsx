// Result Page: Shows test result after submission with review
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../api';
import Navbar from '../components/Navbar';
import { Check, X, Circle, ArrowLeft, RotateCcw, Filter, Trophy, Award, AlertTriangle, Clock, Info } from 'lucide-react';

export default function ResultPage() {
    const { attemptId } = useParams();
    const navigate = useNavigate();

    const [result, setResult] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'correct' | 'wrong' | 'skipped'
    const [leaderboardMe, setLeaderboardMe] = useState(null); // Current user's rank from leaderboard

    // Fetch result with retry logic (preserved from original)
    useEffect(() => {
        let cancelled = false;
        let retries = 0;
        const maxRetries = 3;
        const retryDelay = 1000;

        const fetchResult = async () => {
            try {
                const res = await api.get(`/attempts/${attemptId}/result`);
                if (!cancelled) {
                    setResult(res.data);
                    setLoading(false);
                    // Fetch leaderboard to get current user's rank
                    if (res.data.test_id) {
                        try {
                            const lbRes = await api.get(`/tests/${res.data.test_id}/leaderboard`);
                            if (lbRes.data.me) {
                                setLeaderboardMe({
                                    ...lbRes.data.me,
                                    total_participants: lbRes.data.total_participants
                                });
                            }
                        } catch (lbErr) {
                            // Silently ignore leaderboard fetch errors
                            console.debug('Could not fetch leaderboard rank:', lbErr);
                        }
                    }
                }
            } catch (err) {
                if (cancelled) return;

                // Retry on "not finished" (400) up to 3 times, 1 second apart
                if (err.response?.status === 400 && retries < maxRetries) {
                    retries++;
                    setTimeout(fetchResult, retryDelay);
                    return;
                }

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

    const handleRetake = () => {
        navigate('/dashboard');
    };

    const handleBackToDashboard = () => {
        navigate('/dashboard');
    };

    // Loading state
    if (loading) {
        return (
            <div className="result-page">
                <Navbar onLogout={handleLogout} />
                <div className="container">
                    <div className="result-loading-card">
                        <div className="spinner" />
                        <p>Loading result...</p>
                    </div>
                </div>
            </div>
        );
    }

    // Error state
    if (error || !result) {
        return (
            <div className="result-page">
                <Navbar onLogout={handleLogout} />
                <div className="container">
                    <div className="result-error-card">
                        <div className="alert alert-error" role="alert">
                            {error || 'No result data'}
                        </div>
                        <button onClick={handleBackToDashboard} className="btn btn-primary">
                            Back to Dashboard
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    // Calculate percentage
    const percentage = result.total_marks > 0
        ? Math.round((result.score / result.total_marks) * 100)
        : 0;

    // Determine color class for percentage
    const getPercentageColor = (pct) => {
        if (pct >= 60) return 'success';
        if (pct >= 40) return 'warning';
        return 'danger';
    };

    const percentageColor = getPercentageColor(percentage);

    // Message based on percentage
    const getMessage = (pct) => {
        if (pct >= 60) return 'Great job!';
        if (pct >= 40) return 'Good effort, keep practicing';
        return 'Needs more practice';
    };

    // Filter counts
    const correctCount = result.review?.filter(q => q.is_correct).length || 0;
    const wrongCount = result.review?.filter(q => q.selected_option !== null && !q.is_correct).length || 0;
    const skippedCount = result.review?.filter(q => q.selected_option === null).length || 0;

    // Filter questions based on active filter
    const filteredQuestions = result.review?.filter(q => {
        if (activeFilter === 'all') return true;
        if (activeFilter === 'correct') return q.is_correct;
        if (activeFilter === 'wrong') return q.selected_option !== null && !q.is_correct;
        if (activeFilter === 'skipped') return q.selected_option === null;
        return true;
    }) || [];

    // Get status badge class and text for a question
    const getQuestionStatus = (q) => {
        if (q.selected_option === null) return { class: 'badge-neutral', text: 'Skipped' };
        return q.is_correct
            ? { class: 'badge-success', text: 'Correct' }
            : { class: 'badge-danger', text: 'Wrong' };
    };

    // Format score without decimals
    const formatScore = (score) => {
        const num = Number(score);
        return Number.isInteger(num) ? String(num) : num.toString();
    };

    return (
        <div className="result-page">
            {/* Shared Navbar */}
            <Navbar onLogout={handleLogout} />

            <main className="result-main">
                <div className="container">
                    {/* Summary Card */}
                    <section className="result-summary card" aria-labelledby="result-title">
                        <div className="card-body">
                            {/* Header: Title + Subject Badge + View Leaderboard button (desktop) */}
                            <div className="result-header">
                                <div className="result-title-row">
                                    <h1 id="result-title" className="result-title">{result.test_title}</h1>
                                    {result.subject && (
                                        <span className="badge badge-primary result-subject">{result.subject}</span>
                                    )}
                                    {leaderboardMe && typeof leaderboardMe.rank === 'number' && leaderboardMe.total_participants && (
                                        <span className="badge badge-primary result-rank-badge">
                                            Rank #{leaderboardMe.rank} of {leaderboardMe.total_participants}
                                            {leaderboardMe.tied && ' (tied)'}
                                        </span>
                                    )}
                                </div>
                                {/* View Leaderboard button - on desktop next to title, on mobile below message */}
                                <div className="result-leaderboard-btn-wrap">
                                    <button
                                        onClick={() => navigate(`/leaderboard/${result.test_id}`)}
                                        className="btn btn-secondary"
                                        aria-label={`View leaderboard for ${result.test_title}`}
                                    >
                                        <Trophy className="icon-sm mr-2" aria-hidden="true" />
                                        View Leaderboard
                                    </button>
                                </div>
                            </div>

                            {/* Percentage Ring + Stats Row */}
                            <div className="result-stats-row">
                                {/* Large Percentage Ring */}
                                <div className="result-percentage-ring" role="img" aria-label={`${percentage}% score`}>
                                    <div className="ring-wrapper">
                                        <svg className="ring-svg" viewBox="0 0 180 180" role="presentation">
                                            {/* Background circle */}
                                            <circle
                                                cx="90"
                                                cy="90"
                                                r="76"
                                                fill="none"
                                                stroke="var(--color-border)"
                                                strokeWidth="12"
                                            />
                                            {/* Progress circle */}
                                            <circle
                                                cx="90"
                                                cy="90"
                                                r="76"
                                                fill="none"
                                                stroke={`var(--color-${percentageColor})`}
                                                strokeWidth="12"
                                                strokeDasharray={477.5} // 2 * PI * 76
                                                strokeDashoffset={477.5 - (477.5 * percentage / 100)}
                                                strokeLinecap="round"
                                                className="ring-progress"
                                            />
                                        </svg>
                                        <div className="ring-inner-content">
                                            <span className={`ring-percentage ${percentageColor}`}>{percentage}%</span>
                                        </div>
                                    </div>
                                    <p className="ring-message">{getMessage(percentage)}</p>
                                </div>

                                {/* 4 Small Stat Cards */}
                                <div className="result-stat-cards" role="list">
                                    <article className="result-stat-card" role="listitem">
                                        <div className="result-stat-icon primary">
                                            <Circle className="icon-md" aria-hidden="true" />
                                        </div>
                                        <div className="result-stat-content">
                                            <div className="result-stat-value">{formatScore(result.score)} / {formatScore(result.total_marks)}</div>
                                            <div className="result-stat-label">Score</div>
                                        </div>
                                    </article>
                                    <article className="result-stat-card" role="listitem">
                                        <div className="result-stat-icon success">
                                            <Check className="icon-md" aria-hidden="true" />
                                        </div>
                                        <div className="result-stat-content">
                                            <div className="result-stat-value success">{result.correct}</div>
                                            <div className="result-stat-label">Correct</div>
                                        </div>
                                    </article>
                                    <article className="result-stat-card" role="listitem">
                                        <div className="result-stat-icon danger">
                                            <X className="icon-md" aria-hidden="true" />
                                        </div>
                                        <div className="result-stat-content">
                                            <div className="result-stat-value danger">{result.wrong}</div>
                                            <div className="result-stat-label">Wrong</div>
                                        </div>
                                    </article>
                                    <article className="result-stat-card" role="listitem">
                                        <div className="result-stat-icon neutral">
                                            <Circle className="icon-md" aria-hidden="true" />
                                        </div>
                                        <div className="result-stat-content">
                                            <div className="result-stat-value neutral">{result.unanswered}</div>
                                            <div className="result-stat-label">Unanswered</div>
                                        </div>
                                    </article>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* Submit Reason Notices */}
                    {result.submit_reason && result.submit_reason !== 'manual' && (
                        <div className="alert alert-warning result-submit-notice" role="alert">
                            <AlertTriangle className="icon-sm flex-shrink-0 mt-0-5" aria-hidden="true" />
                            <span>
                                {result.submit_reason === 'left_page' && (
                                    <>Your test was submitted automatically because you left the test page.</>
                                )}
                                {result.submit_reason === 'idle' && (
                                    <>Your test was submitted automatically because no activity was detected.</>
                                )}
                                {result.submit_reason === 'time_up' && (
                                    <>Time ran out, so your test was submitted automatically.</>
                                )}
                            </span>
                        </div>
                    )}

                    {/* Left page count notice (if left_count > 0 and reason is not 'left_page') */}
                    {result.left_count > 0 && result.submit_reason !== 'left_page' && (
                        <div className="alert alert-info result-left-count-notice" role="alert">
                            <Info className="icon-sm flex-shrink-0 mt-0-5" aria-hidden="true" />
                            <span>You left the test page {result.left_count} time{result.left_count > 1 ? 's' : ''} during this test.</span>
                        </div>
                    )}

                    {/* Focus Events Notice (legacy - for backward compatibility) */}
                    {result.focus_events && result.focus_events > 0 && !result.left_count && (
                        <div className="alert alert-warning result-focus-notice" role="alert">
                            <AlertTriangle className="icon-sm flex-shrink-0 mt-0-5" aria-hidden="true" />
                            <span>You left the test page {result.focus_events} time{result.focus_events > 1 ? 's' : ''} during this test.</span>
                        </div>
                    )}

                    {/* Review Section */}
                    {result.review && result.review.length > 0 && (
                        <section className="result-review card" aria-labelledby="review-heading">
                            <div className="card-header">
                                <div className="review-header-row">
                                    <h2 id="review-heading" className="review-title">Answer Review</h2>
                                    {/* Filter Tabs */}
                                    <div className="review-filter" role="tablist" aria-label="Filter questions">
                                        <button
                                            role="tab"
                                            aria-selected={activeFilter === 'all'}
                                            onClick={() => setActiveFilter('all')}
                                            className={`review-filter-btn ${activeFilter === 'all' ? 'active' : ''}`}
                                        >
                                            <Filter className="icon-sm mr-1" aria-hidden="true" />
                                            All ({result.review.length})
                                        </button>
                                        <button
                                            role="tab"
                                            aria-selected={activeFilter === 'correct'}
                                            onClick={() => setActiveFilter('correct')}
                                            className={`review-filter-btn ${activeFilter === 'correct' ? 'active' : ''}`}
                                        >
                                            <Check className="icon-sm mr-1" aria-hidden="true" />
                                            Correct ({correctCount})
                                        </button>
                                        <button
                                            role="tab"
                                            aria-selected={activeFilter === 'wrong'}
                                            onClick={() => setActiveFilter('wrong')}
                                            className={`review-filter-btn ${activeFilter === 'wrong' ? 'active' : ''}`}
                                        >
                                            <X className="icon-sm mr-1" aria-hidden="true" />
                                            Wrong ({wrongCount})
                                        </button>
                                        <button
                                            role="tab"
                                            aria-selected={activeFilter === 'skipped'}
                                            onClick={() => setActiveFilter('skipped')}
                                            className={`review-filter-btn ${activeFilter === 'skipped' ? 'active' : ''}`}
                                        >
                                            <Circle className="icon-sm mr-1" aria-hidden="true" />
                                            Skipped ({skippedCount})
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <div className="card-body">
                                {filteredQuestions.length === 0 ? (
                                    <div className="review-empty">
                                        <p className="text-muted">No questions match this filter.</p>
                                    </div>
                                ) : (
                                    <div className="review-cards">
                                        {/* Error boundary fallback for individual cards */}
                                        {filteredQuestions.map((q, displayIndex) => {
                                            // Find original index for display
                                            const originalIndex = result.review.findIndex(r => r === q);
                                            const displayNumber = originalIndex >= 0 ? originalIndex + 1 : displayIndex + 1;

                                            // Define status variables BEFORE use (case-insensitive comparison)
                                            const selectedLetter = q.selected_option?.toUpperCase?.() ?? null;
                                            const correctLetter = q.correct_option?.toUpperCase?.() ?? null;
                                            const isSkipped = selectedLetter === null;
                                            const isCorrect = q.is_correct === true || q.is_correct === 1;
                                            const isWrong = !isSkipped && !isCorrect;

                                            const status = getQuestionStatus(q);

                                            try {
                                                return (
                                                    <article key={originalIndex >= 0 ? originalIndex : displayIndex} className="review-card">
                                                        {/* Question Header */}
                                                        <div className="review-card-header">
                                                            <div className="review-card-title-row">
                                                                <span className="review-question-number">Question {displayNumber}</span>
                                                                <span className={`badge ${status.class}`}>{status.text}</span>
                                                                <span className="badge badge-neutral review-marks">{q.marks} mark{q.marks > 1 ? 's' : ''}</span>
                                                            </div>
                                                        </div>

                                                        {/* Question Text */}
                                                        <p className="review-question-text">{q.question_text}</p>

                                                        {/* Options */}
                                                        <div className="review-options-grid">
                                                            {['A', 'B', 'C', 'D'].map((opt) => {
                                                                const optUpper = opt.toUpperCase();
                                                                const isCorrectOpt = optUpper === correctLetter;
                                                                const isSelected = optUpper === selectedLetter;

                                                                // Determine option variant
                                                                let variant = 'neutral'; // 'correct' | 'wrong' | 'your-correct' | 'neutral'
                                                                let label = null;

                                                                if (isCorrectOpt && isSelected) {
                                                                    variant = 'your-correct';
                                                                    label = 'Your answer';
                                                                } else if (isCorrectOpt) {
                                                                    variant = 'correct';
                                                                    label = 'Correct answer';
                                                                } else if (isSelected) {
                                                                    variant = 'wrong';
                                                                    label = 'Your answer';
                                                                }

                                                                return (
                                                                    <div
                                                                        key={opt}
                                                                        className={`review-option ${variant}`}
                                                                        role="listitem"
                                                                    >
                                                                        <span className="review-option-letter">{opt}</span>
                                                                        <span className="review-option-text">{q[`opt_${opt.toLowerCase()}`]}</span>
                                                                        {isCorrectOpt && (
                                                                            <Check className="review-option-check" aria-hidden="true" />
                                                                        )}
                                                                        {isSelected && !isCorrectOpt && (
                                                                            <X className="review-option-cross" aria-hidden="true" />
                                                                        )}
                                                                        {label && <span className="review-option-label">{label}</span>}
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>

                                                        {/* Skipped note */}
                                                        {isSkipped && (
                                                            <p className="review-skipped-note">You did not answer this question</p>
                                                        )}
                                                    </article>
                                                );
                                            } catch (err) {
                                                console.error('Error rendering review card:', err);
                                                return (
                                                    <article key={`error-${displayIndex}`} className="review-card">
                                                        <div className="alert alert-error" role="alert">
                                                            Could not display this question's review.
                                                        </div>
                                                    </article>
                                                );
                                            }
                                        })}
                                    </div>
                                )}
                            </div>
                        </section>
                    )}

                    {/* Footer */}
                    <footer className="result-footer">
                        <div className="result-footer-inner">
                            <button
                                onClick={handleRetake}
                                className="btn btn-secondary"
                            >
                                <RotateCcw className="icon-sm mr-2" aria-hidden="true" />
                                Retake Test
                            </button>
                            <button
                                onClick={handleBackToDashboard}
                                className="btn btn-primary"
                            >
                                <ArrowLeft className="icon-sm mr-2" aria-hidden="true" />
                                Back to Dashboard
                            </button>
                        </div>
                    </footer>
                </div>
            </main>
        </div>
    );
}