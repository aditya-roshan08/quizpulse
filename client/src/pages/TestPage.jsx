// Test Page: Real test-taking UI with timer, question palette, navigation, auto-save, and submit
import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../api';

export default function TestPage() {
    const { attemptId } = useParams();
    const navigate = useNavigate();

    // Main data states
    const [data, setData] = useState(null);         // Full response from GET /attempts/:id
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // UI states
    const [currentIndex, setCurrentIndex] = useState(0);   // Index in questions array (0-based)
    const [saving, setSaving] = useState(false);
    const [saveStatus, setSaveStatus] = useState('');      // 'saving' | 'saved' | 'error'
    const [saveError, setSaveError] = useState('');

    // Timer states
    const [secondsRemaining, setSecondsRemaining] = useState(null); // null = not loaded yet
    const [timerColor, setTimerColor] = useState('normal'); // 'normal' | 'warning' | 'danger'
    const [submitted, setSubmitted] = useState(false); // Prevent double submit (used in render)
    const timerIntervalRef = useRef(null);
    const syncIntervalRef = useRef(null);
    const autoSubmittedRef = useRef(false); // Prevent double auto-submit

    // Submit confirmation modal
    const [showSubmitModal, setShowSubmitModal] = useState(false);

    // Auto-submit when timer reaches 0 (defined early so timer effect can use it)
    const handleAutoSubmit = useCallback(async () => {
        if (submitted) return; // Already submitted
        setSubmitted(true);

        // Clear intervals
        if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
        if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);

        setSaveStatus('saving');
        setSaveError('Time is up! Submitting...');

        try {
            await api.post(`/attempts/${attemptId}/submit`);
            navigate(`/result/${attemptId}`);
        } catch (err) {
            console.error('Auto-submit failed:', err);
            // Still navigate to result - server will finalize the attempt
            navigate(`/result/${attemptId}`);
        }
    }, [attemptId, navigate, submitted]);

    // Fetch attempt details (includes questions + saved answers) on mount
    useEffect(() => {
        const fetchAttempt = async () => {
            try {
                const res = await api.get(`/attempts/${attemptId}`);

                // Handle auto-submitted response (when server auto-finishes expired attempt)
                if (res.data.auto_submitted) {
                    // Server auto-submitted the attempt, redirect to result page
                    navigate(`/result/${attemptId}`);
                    return;
                }

                setData(res.data);
                // Ensure seconds_remaining is a number (not string) and not negative
                const secs = Math.max(0, Number(res.data.seconds_remaining) || 0);
                setSecondsRemaining(secs);
                // Restore current question index from sessionStorage if available
                const savedIndex = sessionStorage.getItem(`attempt_${attemptId}_index`);
                if (savedIndex !== null) {
                    setCurrentIndex(parseInt(savedIndex, 10));
                }
            } catch (err) {
                // Handle specific error cases from backend
                if (err.response?.status === 404) {
                    setError('Attempt not found');
                } else if (err.response?.status === 403) {
                    setError('Not authorized to view this attempt');
                } else if (err.response?.status === 400) {
                    const msg = err.response?.data?.message || 'Cannot access this attempt';
                    const finished = err.response?.data?.finished;
                    const timeExpired = err.response?.data?.time_expired;
                    if (finished) {
                        // Redirect to result page for finished attempts
                        navigate(`/result/${attemptId}`);
                        return;
                    } else if (timeExpired) {
                        // Time expired - still allow viewing, timer will be 0
                        setError(`${msg}. Time has expired.`);
                        setSecondsRemaining(0);
                    } else {
                        setError(msg);
                    }
                } else {
                    setError('Failed to load test');
                }
            } finally {
                setLoading(false);
            }
        };
        fetchAttempt();
    }, [attemptId, navigate]);

    // Save current index to sessionStorage whenever it changes
    useEffect(() => {
        if (data) {
            sessionStorage.setItem(`attempt_${attemptId}_index`, currentIndex.toString());
        }
    }, [currentIndex, attemptId, data]);

    // Timer countdown: decrement every second
    useEffect(() => {
        // Don't start timer until secondsRemaining is loaded (not null)
        if (secondsRemaining === null) return;

        if (secondsRemaining <= 0) {
            // Time's up - auto submit once (use ref to prevent double fire)
            if (!autoSubmittedRef.current) {
                autoSubmittedRef.current = true;
                handleAutoSubmit();
            }
            return;
        }

        timerIntervalRef.current = setInterval(() => {
            setSecondsRemaining(prev => {
                if (prev === null) return prev; // Safety check
                const next = prev - 1;
                if (next <= 0) {
                    // Time's up - auto submit once
                    if (!autoSubmittedRef.current) {
                        autoSubmittedRef.current = true;
                        handleAutoSubmit();
                    }
                    return 0;
                }
                return next;
            });
        }, 1000);

        return () => {
            if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
        };
    }, [secondsRemaining, handleAutoSubmit]);

    // Timer color based on remaining time
    useEffect(() => {
        if (secondsRemaining === null) return; // Not loaded yet
        if (secondsRemaining <= 60) setTimerColor('danger');      // Red under 1 min
        else if (secondsRemaining <= 300) setTimerColor('warning'); // Orange under 5 min
        else setTimerColor('normal');
    }, [secondsRemaining]);

    // Sync with server every 30 seconds to correct timer drift
    useEffect(() => {
        if (secondsRemaining === null) return; // Not loaded yet

        syncIntervalRef.current = setInterval(async () => {
            if (secondsRemaining <= 0 || submitted) return;
            try {
                const res = await api.get(`/attempts/${attemptId}`);

                // Handle auto-submitted response during sync
                if (res.data.auto_submitted) {
                    if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
                    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
                    navigate(`/result/${attemptId}`);
                    return;
                }

                const serverSecs = Math.max(0, Number(res.data.seconds_remaining) || 0);
                // Only correct if server time differs significantly (more than 2 seconds)
                if (Math.abs(serverSecs - secondsRemaining) > 2) {
                    setSecondsRemaining(serverSecs);
                }
                // Also refresh answers in case of concurrent updates
                setData(res.data);
            } catch (err) {
                // Ignore sync errors - timer continues locally
                console.warn('Timer sync failed:', err.message);
            }
        }, 30000);

        return () => {
            if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
        };
    }, [attemptId, secondsRemaining, submitted, navigate]);

    // Re-sync timer when tab becomes visible again (handles inactive tab)
    useEffect(() => {
        if (secondsRemaining === null) return; // Not loaded yet

        const handleVisibilityChange = async () => {
            if (document.visibilityState === 'visible' && !submitted && secondsRemaining > 0) {
                try {
                    const res = await api.get(`/attempts/${attemptId}`);

                    // Handle auto-submitted response
                    if (res.data.auto_submitted) {
                        if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
                        if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
                        navigate(`/result/${attemptId}`);
                        return;
                    }

                    const serverSecs = Math.max(0, Number(res.data.seconds_remaining) || 0);
                    // Correct timer if server time differs significantly
                    if (Math.abs(serverSecs - secondsRemaining) > 2) {
                        setSecondsRemaining(serverSecs);
                    }
                    // Refresh answers
                    setData(res.data);
                } catch (err) {
                    console.warn('Visibility sync failed:', err.message);
                }
            }
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
    }, [attemptId, secondsRemaining, submitted, navigate]);

    // Optimistic update helper: update data.answers locally immediately
    const updateAnswerOptimistic = useCallback((q_id, selected_option, is_marked) => {
        setData(prev => {
            if (!prev) return prev;
            const key = String(q_id);
            const newAnswers = {
                ...prev.answers,
                [key]: {
                    selected_option: selected_option?.toUpperCase() ?? null,
                    is_marked: Boolean(is_marked)
                }
            };
            return { ...prev, answers: newAnswers };
        });
    }, []);

    // Rollback helper: restore previous answer state on API error
    const rollbackAnswer = useCallback((q_id, previousAnswer) => {
        setData(prev => {
            if (!prev) return prev;
            const key = String(q_id);
            const newAnswers = { ...prev.answers };
            if (previousAnswer) {
                newAnswers[key] = previousAnswer;
            } else {
                delete newAnswers[key];
            }
            return { ...prev, answers: newAnswers };
        });
    }, []);

    // Auto-save function: calls PUT /attempts/:id/answer with optimistic update
    const saveAnswer = useCallback(async (q_id, selected_option, is_marked) => {
        if (!data) return; // Not loaded yet

        const key = String(q_id);
        const previousAnswer = data.answers?.[key] ?? null;

        // Optimistic update: update UI immediately
        updateAnswerOptimistic(q_id, selected_option, is_marked);

        setSaving(true);
        setSaveStatus('saving');
        setSaveError('');

        try {
            await api.put(`/attempts/${attemptId}/answer`, {
                q_id,
                selected_option,
                is_marked
            });
            setSaveStatus('saved');
            setTimeout(() => setSaveStatus(''), 2000);
        } catch (err) {
            // Rollback on error
            rollbackAnswer(q_id, previousAnswer);
            setSaveStatus('error');
            const msg = err.response?.data?.message || 'Failed to save answer';
            setSaveError(msg);
            setTimeout(() => { setSaveStatus(''); setSaveError(''); }, 3000);
        } finally {
            setSaving(false);
        }
    }, [attemptId, data, updateAnswerOptimistic, rollbackAnswer]);

    // Submit attempt: calls POST /attempts/:id/submit
    const handleSubmit = useCallback(async () => {
        if (submitted) return;
        setSubmitted(true);

        // Clear intervals
        if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
        if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);

        setSaving(true);
        setSaveStatus('saving');

        try {
            await api.post(`/attempts/${attemptId}/submit`);
            // Navigate to result page
            navigate(`/result/${attemptId}`);
        } catch (err) {
            console.error('Submit failed:', err);
            // Even if submit fails, navigate to result - server will finalize the attempt
            navigate(`/result/${attemptId}`);
        } finally {
            setSaving(false);
        }
    }, [attemptId, navigate, submitted]);

    // Handlers for student actions on a question
    const handleOptionSelect = (q_id, option) => {
        if (secondsRemaining === null || secondsRemaining <= 0) return; // Don't allow changes before load or after time up
        const saved = data?.answers?.[String(q_id)] || {};
        saveAnswer(q_id, option, saved.is_marked || false);
    };

    const handleMarkToggle = (q_id) => {
        if (secondsRemaining === null || secondsRemaining <= 0) return;
        const saved = data?.answers?.[String(q_id)] || {};
        const newMarked = !saved.is_marked;
        saveAnswer(q_id, saved.selected_option || null, newMarked);
    };

    const handleClear = (q_id) => {
        if (secondsRemaining === null || secondsRemaining <= 0) return;
        const saved = data?.answers?.[String(q_id)] || {};
        saveAnswer(q_id, null, saved.is_marked || false);
    };

    // Open submit confirmation modal
    const handleSubmitClick = () => {
        if (secondsRemaining === null || secondsRemaining <= 0) return;
        setShowSubmitModal(true);
    };

    // Navigation handlers
    const goPrev = () => {
        if (currentIndex > 0) setCurrentIndex(i => i - 1);
    };

    const goNext = () => {
        if (data && currentIndex < data.questions.length - 1) setCurrentIndex(i => i + 1);
    };

    const goToQuestion = (index) => {
        if (index >= 0 && data && index < data.questions.length) {
            setCurrentIndex(index);
        }
    };

    // Calculate summary counts
    const getSummary = () => {
        if (!data?.questions || !data?.answers) return { answered: 0, marked: 0, notAnswered: 0 };
        let answered = 0, marked = 0, notAnswered = 0;
        data.questions.forEach(q => {
            const ans = data.answers[String(q.q_id)];
            if (ans?.selected_option) {
                answered++;
                if (ans.is_marked) marked++;
            } else {
                notAnswered++;
                if (ans?.is_marked) marked++;
            }
        });
        return { answered, marked, notAnswered };
    };

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
            if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
        };
    }, []);

    // Format seconds as MM:SS
    const formatTime = (secs) => {
        const m = Math.floor(secs / 60).toString().padStart(2, '0');
        const s = (secs % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    };

    // Render helpers
    const currentQuestion = data?.questions?.[currentIndex];
    const summary = getSummary();
    const totalQuestions = data?.questions?.length || 0;
    const answeredCount = summary.answered;

    if (loading) return <div className="loading">Loading test...</div>;
    if (error && !data) return (
        <div className="dashboard-container">
            <div className="dashboard-card">
                <div className="message error">{error}</div>
                <button onClick={() => navigate('/dashboard')} className="btn-secondary">Back to Dashboard</button>
            </div>
        </div>
    );
    if (!data || !data.questions?.length) return <div className="loading">No questions found</div>;
    // Wait for timer to load from server
    if (secondsRemaining === null) return <div className="loading">Loading test...</div>;

    return (
        <div className="test-page">
            {/* Header */}
            <header className="test-header">
                <div className="test-title-area">
                    <h2>{data.test_title}</h2>
                    <div className="timer-container">
                        <span className={`timer-display ${timerColor}`}>{formatTime(secondsRemaining)}</span>
                        {secondsRemaining <= 0 && <span className="timer-expired">Time's up!</span>}
                    </div>
                </div>
                <div className="test-meta">
                    <span>Q{currentIndex + 1} of {totalQuestions}</span>
                    <button onClick={handleLogout} className="btn-secondary btn-sm">Logout</button>
                </div>
            </header>

            {/* Main content: Question area + Palette sidebar */}
            <main className="test-main">
                {/* Question Panel */}
                <section className="question-panel" role="main" aria-label="Question">
                    {currentQuestion && (
                        <article className="question-card">
                            {/* Question number badge */}
                            <div className="question-header">
                                <span className="question-number">Question {currentIndex + 1}</span>
                                <span className="question-marks">{currentQuestion.marks} mark{currentQuestion.marks > 1 ? 's' : ''}</span>
                            </div>

                            {/* Question text */}
                            <p className="question-text">{currentQuestion.question_text}</p>

                            {/* Options as radio buttons */}
                            <fieldset className="options-fieldset">
                                <legend className="sr-only">Select an option</legend>
                                <div className="options-grid-radio">
                                    {['A', 'B', 'C', 'D'].map((opt) => {
                                        const saved = data.answers?.[String(currentQuestion.q_id)];
                                        const isSelected = saved?.selected_option === opt;
                                        const disabled = saving || secondsRemaining === null || secondsRemaining <= 0;
                                        return (
                                            <label key={opt} className={`option-radio ${saved?.is_marked ? 'marked' : ''}`}>
                                                <input
                                                    type="radio"
                                                    name={`q_${currentQuestion.q_id}`}
                                                    value={opt}
                                                    checked={isSelected}
                                                    onChange={() => handleOptionSelect(currentQuestion.q_id, opt)}
                                                    disabled={disabled}
                                                />
                                                <span className="option-letter">{opt}.</span>
                                                <span className="option-text">{currentQuestion[`opt_${opt.toLowerCase()}`]}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </fieldset>

                            {/* Question actions */}
                            <div className="question-actions">
                                <button onClick={goPrev} disabled={currentIndex === 0 || secondsRemaining === null || secondsRemaining <= 0} className="btn-secondary btn-sm">
                                    ← Previous
                                </button>
                                <button
                                    onClick={() => handleMarkToggle(currentQuestion.q_id)}
                                    disabled={secondsRemaining === null || secondsRemaining <= 0}
                                    className={`btn-secondary btn-sm ${data.answers?.[String(currentQuestion.q_id)]?.is_marked ? 'active' : ''}`}
                                    aria-pressed={data.answers?.[String(currentQuestion.q_id)]?.is_marked}
                                >
                                    {data.answers?.[String(currentQuestion.q_id)]?.is_marked ? '✓ Marked for Review' : 'Mark for Review'}
                                </button>
                                <button
                                    onClick={() => handleClear(currentQuestion.q_id)}
                                    disabled={!data.answers?.[String(currentQuestion.q_id)]?.selected_option || secondsRemaining === null || secondsRemaining <= 0}
                                    className="btn-secondary btn-sm"
                                >
                                    Clear Answer
                                </button>
                                <button onClick={goNext} disabled={currentIndex === totalQuestions - 1 || secondsRemaining === null || secondsRemaining <= 0} className="btn-primary btn-sm">
                                    Next →
                                </button>
                            </div>
                        </article>
                    )}

                    {/* Summary line + Submit button */}
                    <div className="test-summary-bar">
                        <div className="test-summary">
                            <span>Answered: <strong>{summary.answered}</strong></span>
                            <span>Marked: <strong>{summary.marked}</strong></span>
                            <span>Not Answered: <strong>{summary.notAnswered}</strong></span>
                        </div>
                        <button
                            onClick={handleSubmitClick}
                            disabled={secondsRemaining === null || secondsRemaining <= 0 || submitted}
                            className="btn-primary btn-sm submit-btn"
                        >
                            Submit Test
                        </button>
                    </div>
                </section>

                {/* Question Palette Sidebar */}
                <aside className="palette-sidebar" aria-label="Question palette">
                    <h3>Question Palette</h3>

                    {/* Legend */}
                    <div className="palette-legend" role="img" aria-label="Palette color legend">
                        <span className="legend-item"><span className="legend-color not-answered"></span> Not Answered</span>
                        <span className="legend-item"><span className="legend-color answered"></span> Answered</span>
                        <span className="legend-item"><span className="legend-color marked"></span> Marked for Review</span>
                        <span className="legend-item"><span className="legend-color current"></span> Current</span>
                    </div>

                    {/* Grid of question buttons */}
                    <div className="palette-grid" role="list" aria-label="Questions">
                        {data.questions.map((q, index) => {
                            const ans = data.answers?.[String(q.q_id)];
                            const isAnswered = !!ans?.selected_option;
                            const isMarked = !!ans?.is_marked;
                            const isCurrent = index === currentIndex;

                            // Determine color class
                            let statusClass = 'not-answered';
                            if (isCurrent) statusClass = 'current';
                            else if (isMarked) statusClass = 'marked';
                            else if (isAnswered) statusClass = 'answered';

                            return (
                                <button
                                    key={q.q_id}
                                    onClick={() => goToQuestion(index)}
                                    disabled={secondsRemaining === null || secondsRemaining <= 0}
                                    className={`palette-btn ${statusClass}`}
                                    aria-current={isCurrent ? 'true' : 'false'}
                                    aria-label={`Question ${index + 1}${isAnswered ? ', answered' : ''}${isMarked ? ', marked for review' : ''}${isCurrent ? ', current' : ''}`}
                                    role="listitem"
                                >
                                    {index + 1}
                                </button>
                            );
                        })}
                    </div>
                </aside>
            </main>

            {/* Save status indicator */}
            {saveStatus && (
                <div className={`save-indicator ${saveStatus}`} role="status" aria-live="polite">
                    {saveStatus === 'saving' && 'Saving...'}
                    {saveStatus === 'saved' && 'Saved'}
                    {saveStatus === 'error' && saveError}
                </div>
            )}

            {/* Submit Confirmation Modal */}
            {showSubmitModal && (
                <div className="modal-overlay" onClick={() => setShowSubmitModal(false)} role="dialog" aria-modal="true" aria-labelledby="submit-modal-title">
                    <div className="modal" onClick={e => e.stopPropagation()}>
                        <h3 id="submit-modal-title">Submit Test?</h3>
                        <p>You have answered <strong>{answeredCount} of {totalQuestions}</strong> questions.</p>
                        <p>Are you sure you want to submit now?</p>
                        <div className="modal-actions">
                            <button onClick={() => setShowSubmitModal(false)} className="btn-secondary">No, Continue</button>
                            <button onClick={() => { setShowSubmitModal(false); handleSubmit(); }} className="btn-primary" disabled={submitted}>
                                {submitted ? 'Submitting...' : 'Yes, Submit'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}