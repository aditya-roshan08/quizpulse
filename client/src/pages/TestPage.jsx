// Test Page: Real test-taking UI with timer, question palette, navigation, auto-save, and submit
import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../api';
import { Clock, Flag, Check, ChevronLeft, ChevronRight, X, AlertTriangle } from 'lucide-react';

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

    // Tab-switch warning states
    const [focusEventCount, setFocusEventCount] = useState(0);
    const [showFocusModal, setShowFocusModal] = useState(false);
    const focusModalCountRef = useRef(0); // Track which warning number we're on
    const awayStartRef = useRef(null);    // Timestamp when away episode started
    const isAwayRef = useRef(false);      // Whether we're currently in an away episode
    const hasWarnedRef = useRef(false);   // Whether we've already warned for current episode
    const episodeSourceRef = useRef(null); // 'visibility' | 'blur' | null - which event started current episode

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

    // Tab-switch warning: send event to server and show modal
    const handleFocusEvent = useCallback(async (awaySeconds) => {
        if (awaySeconds < 1) return; // Ignore episodes shorter than 1 second

        try {
            const res = await api.post(`/attempts/${attemptId}/events`, {
                type: 'left_page',
                away_seconds: awaySeconds
            });
            // Update count from server response
            setFocusEventCount(res.data.count);
        } catch (err) {
            console.error('Failed to record focus event:', err);
        }
    }, [attemptId]);

    // Handle visibility change (tab switch, minimize, etc.) - PRIMARY detector
    const handleVisibilityChange = useCallback(() => {
        // Don't track if: submit modal open, auto-submit overlay showing, submitting, or finished
        if (showSubmitModal || autoSubmittedRef.current || submitted || secondsRemaining === null || secondsRemaining <= 0) {
            return;
        }

        const now = Date.now();

        if (document.hidden) {
            // Page became hidden - start away episode (only if not already tracking from blur)
            if (!isAwayRef.current && episodeSourceRef.current !== 'blur') {
                isAwayRef.current = true;
                awayStartRef.current = now;
                hasWarnedRef.current = false;
                episodeSourceRef.current = 'visibility';
            }
        } else {
            // Page became visible - end away episode if we were away (and we started it)
            if (isAwayRef.current && awayStartRef.current && episodeSourceRef.current === 'visibility') {
                const awayMs = now - awayStartRef.current;
                const awaySeconds = Math.floor(awayMs / 1000); // Use floor so <1000ms = 0 seconds
                isAwayRef.current = false;
                awayStartRef.current = null;
                episodeSourceRef.current = null;

                if (awaySeconds >= 1 && !hasWarnedRef.current) {
                    hasWarnedRef.current = true;
                    handleFocusEvent(awaySeconds);
                    // Increment local count for modal display
                    focusModalCountRef.current += 1;
                    setShowFocusModal(true);
                }
            }
        }
    }, [showSubmitModal, submitted, secondsRemaining, handleFocusEvent]);

    // Handle window blur/focus (BACKUP detector - only used if visibilitychange didn't fire)
    const handleBlur = useCallback(() => {
        // Don't track if: submit modal open, auto-submit overlay showing, submitting, or finished
        if (showSubmitModal || autoSubmittedRef.current || submitted || secondsRemaining === null || secondsRemaining <= 0) {
            return;
        }

        const now = Date.now();

        // Only start if not already away AND visibilitychange isn't tracking
        if (!isAwayRef.current && episodeSourceRef.current !== 'visibility') {
            isAwayRef.current = true;
            awayStartRef.current = now;
            hasWarnedRef.current = false;
            episodeSourceRef.current = 'blur';
        }
    }, [showSubmitModal, submitted, secondsRemaining]);

    const handleFocus = useCallback(() => {
        // Don't track if: submit modal open, auto-submit overlay showing, submitting, or finished
        if (showSubmitModal || autoSubmittedRef.current || submitted || secondsRemaining === null || secondsRemaining <= 0) {
            return;
        }

        const now = Date.now();

        // Only end if we started this episode via blur
        if (isAwayRef.current && awayStartRef.current && episodeSourceRef.current === 'blur') {
            const awayMs = now - awayStartRef.current;
            const awaySeconds = Math.floor(awayMs / 1000); // Use floor so <1000ms = 0 seconds
            isAwayRef.current = false;
            awayStartRef.current = null;
            episodeSourceRef.current = null;

            if (awaySeconds >= 1 && !hasWarnedRef.current) {
                hasWarnedRef.current = true;
                handleFocusEvent(awaySeconds);
                focusModalCountRef.current += 1;
                setShowFocusModal(true);
            }
        }
    }, [showSubmitModal, submitted, secondsRemaining, handleFocusEvent]);

    // Attach/detach focus/blur and visibilitychange listeners
    useEffect(() => {
        if (secondsRemaining === null) return; // Not loaded yet

        // Add event listeners
        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('blur', handleBlur);
        window.addEventListener('focus', handleFocus);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('blur', handleBlur);
            window.removeEventListener('focus', handleFocus);
        };
    }, [secondsRemaining, handleVisibilityChange, handleBlur, handleFocus]);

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
    const markedCount = summary.marked;
    const progressPercent = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;

    // Timer color class for pill
    const timerPillClass = secondsRemaining <= 60 ? 'danger' : secondsRemaining <= 300 ? 'warning' : '';

    // Loading state
    if (loading) {
        return (
            <div className="test-loading">
                <div className="test-loading-card">
                    <div className="spinner" />
                    <p>Loading test...</p>
                </div>
            </div>
        );
    }

    // Error state (no data)
    if (error && !data) {
        return (
            <div className="test-error">
                <div className="test-error-card">
                    <div className="alert alert-error" role="alert">
                        {error}
                    </div>
                    <button onClick={() => navigate('/dashboard')} className="btn btn-primary">
                        Back to Dashboard
                    </button>
                </div>
            </div>
        );
    }

    // No questions
    if (!data || !data.questions?.length) {
        return (
            <div className="test-loading">
                <div className="test-loading-card">
                    <div className="spinner" />
                    <p>No questions found</p>
                </div>
            </div>
        );
    }

    // Wait for timer to load from server
    if (secondsRemaining === null) {
        return (
            <div className="test-loading">
                <div className="test-loading-card">
                    <div className="spinner" />
                    <p>Loading test...</p>
                </div>
            </div>
        );
    }

    const isLastQuestion = currentIndex === totalQuestions - 1;

    return (
        <div className="test-page">
            {/* Auto-submit overlay (full screen) */}
            {autoSubmittedRef.current && secondsRemaining <= 0 && (
                <div className="autosubmit-overlay" role="alert" aria-live="assertive">
                    <div className="spinner" />
                    <h3>Time is up!</h3>
                    <p>Submitting your test automatically...</p>
                </div>
            )}

            {/* Sticky Top Bar */}
            <header className="test-topbar">
                <div className="test-topbar-inner">
                    <div className="test-topbar-left">
                        <h1 className="test-topbar-title">{data.test_title}</h1>
                        <span className="badge badge-primary test-topbar-subject">{data.subject}</span>
                        {/* Focus event badge - shows after first warning */}
                        {focusEventCount > 0 && (
                            <span className="badge badge-warning test-focus-badge ml-2" role="status" aria-live="polite">
                                <AlertTriangle className="icon-xs mr-1" aria-hidden="true" />
                                Left page: {focusEventCount} time{focusEventCount > 1 ? 's' : ''}
                            </span>
                        )}
                    </div>
                    <div className="test-topbar-right">
                        <div className={`timer-pill ${timerPillClass}`} role="timer" aria-live="polite" aria-label={`Time remaining: ${formatTime(secondsRemaining)}`}>
                            <Clock className="timer-pill-icon" aria-hidden="true" />
                            <span>{formatTime(secondsRemaining)}</span>
                        </div>
                        <button
                            onClick={handleSubmitClick}
                            disabled={secondsRemaining <= 0 || submitted}
                            className="btn btn-primary"
                            aria-label="Submit test"
                        >
                            Submit Test
                        </button>
                    </div>
                </div>
            </header>

            {/* Progress Bar */}
            <div className="test-progress">
                <div className="test-progress-inner">
                    <div className="progress-bar-wrap" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Question progress">
                        <div className="progress-bar-fill" style={{ width: `${progressPercent}%` }} />
                    </div>
                    <div className="progress-bar-labels">
                        <span><strong>{answeredCount} of {totalQuestions} answered</strong></span>
                    </div>
                </div>
            </div>

            {/* Main Content: Question Panel + Palette Sidebar */}
            <main className="test-content" role="main">
                {/* Question Panel (Left Column) */}
                <section className="question-panel" aria-label="Question">
                    {currentQuestion && (
                        <article className="question-card">
                            {/* Question Header */}
                            <div className="question-card-header">
                                <span className="question-number-badge">Question {currentIndex + 1} of {totalQuestions}</span>
                                <span className="question-marks-badge">{currentQuestion.marks} mark{currentQuestion.marks > 1 ? 's' : ''}</span>
                            </div>

                            {/* Question Text */}
                            <p className="question-text">{currentQuestion.question_text}</p>

                            {/* Option Cards */}
                            <div className="options-grid">
                                {['A', 'B', 'C', 'D'].map((opt) => {
                                    const saved = data.answers?.[String(currentQuestion.q_id)];
                                    const isSelected = saved?.selected_option === opt;
                                    const disabled = saving || secondsRemaining === null || secondsRemaining <= 0;

                                    return (
                                        <button
                                            key={opt}
                                            type="button"
                                            onClick={() => handleOptionSelect(currentQuestion.q_id, opt)}
                                            disabled={disabled}
                                            className={`option-card ${isSelected ? 'selected' : ''} ${disabled ? 'disabled' : ''}`}
                                            aria-pressed={isSelected}
                                            aria-label={`Option ${opt}: ${currentQuestion[`opt_${opt.toLowerCase()}`]}`}
                                        >
                                            <span className="option-letter-circle">{opt}</span>
                                            <span className="option-text">{currentQuestion[`opt_${opt.toLowerCase()}`]}</span>
                                            {isSelected && <Check className="option-check" aria-hidden="true" />}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Question Footer */}
                            <div className="question-footer">
                                <div className="question-nav">
                                    <button
                                        onClick={goPrev}
                                        disabled={currentIndex === 0 || secondsRemaining === null || secondsRemaining <= 0}
                                        className="btn btn-secondary btn-sm"
                                        aria-label="Previous question"
                                    >
                                        <ChevronLeft className="icon-sm mr-2" aria-hidden="true" />
                                        Previous
                                    </button>

                                    <button
                                        onClick={() => handleMarkToggle(currentQuestion.q_id)}
                                        disabled={secondsRemaining === null || secondsRemaining <= 0}
                                        className={`btn btn-secondary btn-sm ${data.answers?.[String(currentQuestion.q_id)]?.is_marked ? 'btn-warning' : ''}`}
                                        aria-pressed={data.answers?.[String(currentQuestion.q_id)]?.is_marked}
                                        aria-label={data.answers?.[String(currentQuestion.q_id)]?.is_marked ? 'Unmark for review' : 'Mark for review'}
                                    >
                                        <Flag className={`icon-sm mr-2 ${data.answers?.[String(currentQuestion.q_id)]?.is_marked ? 'fill-current' : ''}`} aria-hidden="true" />
                                        {data.answers?.[String(currentQuestion.q_id)]?.is_marked ? 'Marked for Review' : 'Mark for Review'}
                                    </button>

                                    <button
                                        onClick={() => handleClear(currentQuestion.q_id)}
                                        disabled={!data.answers?.[String(currentQuestion.q_id)]?.selected_option || secondsRemaining === null || secondsRemaining <= 0}
                                        className="btn btn-ghost btn-sm"
                                        aria-label="Clear answer"
                                    >
                                        Clear Answer
                                    </button>

                                    {isLastQuestion ? (
                                        <span className="text-muted text-sm" style={{ display: 'flex', alignItems: 'center', padding: '0 8px' }}>
                                            Last question — use Submit Test
                                        </span>
                                    ) : (
                                        <button
                                            onClick={goNext}
                                            disabled={secondsRemaining === null || secondsRemaining <= 0}
                                            className="btn btn-primary btn-sm"
                                            aria-label="Next question"
                                        >
                                            Next
                                            <ChevronRight className="icon-sm ml-2" aria-hidden="true" />
                                        </button>
                                    )}
                                </div>

                                {/* Save Status Inline */}
                                {saveStatus && (
                                    <div className={`save-status-inline ${saveStatus}`} role="status" aria-live="polite">
                                        {saveStatus === 'saving' && (
                                            <>
                                                <div className="spinner-sm" aria-hidden="true" />
                                                Saving...
                                            </>
                                        )}
                                        {saveStatus === 'saved' && (
                                            <>
                                                <Check className="icon-sm" aria-hidden="true" />
                                                Saved
                                            </>
                                        )}
                                        {saveStatus === 'error' && (
                                            <>
                                                <X className="icon-sm" aria-hidden="true" />
                                                {saveError}
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        </article>
                    )}
                </section>

                {/* Palette Sidebar (Right Column) */}
                <aside className="palette-sidebar" aria-label="Question palette">
                    <div className="palette-header">
                        <h2 className="palette-title">Question Palette</h2>
                        {/* Counts as pills - single row below title */}
                        <div className="palette-counts" role="status" aria-live="polite">
                            <span className="palette-count-pill answered">
                                <span className="palette-count-dot" aria-hidden="true" />
                                <span>{summary.answered} Answered</span>
                            </span>
                            <span className="palette-count-pill marked">
                                <span className="palette-count-dot" aria-hidden="true" />
                                <span>{summary.marked} Marked</span>
                            </span>
                            <span className="palette-count-pill not-answered">
                                <span className="palette-count-dot" aria-hidden="true" />
                                <span>{summary.notAnswered} Not Answered</span>
                            </span>
                        </div>
                    </div>

                    {/* Legend - only show Current indicator (others shown in counts above) */}
                    <div className="palette-legend" role="img" aria-label="Palette color legend">
                        <span className="legend-item"><span className="legend-color current"></span> Current Question</span>
                    </div>

                    {/* Grid of question buttons */}
                    <div className="palette-grid" role="list" aria-label="Questions">
                        {data.questions.map((q, index) => {
                            const ans = data.answers?.[String(q.q_id)];
                            const isAnswered = !!ans?.selected_option;
                            const isMarked = !!ans?.is_marked;
                            const isCurrent = index === currentIndex;

                            // Determine base status class (for non-current questions)
                            let statusClass = 'not-answered';
                            if (isMarked) statusClass = 'marked';
                            else if (isAnswered) statusClass = 'answered';

                            // For current question: combine status with current
                            // We'll use CSS to handle: current keeps status color + indigo ring
                            const className = `palette-btn ${statusClass}${isCurrent ? ' current' : ''}`;

                            // For answered+marked current: add a green dot indicator
                            const showGreenDot = isCurrent && isAnswered && isMarked;

                            return (
                                <button
                                    key={q.q_id}
                                    onClick={() => goToQuestion(index)}
                                    disabled={secondsRemaining === null || secondsRemaining <= 0}
                                    className={className}
                                    aria-current={isCurrent ? 'true' : 'false'}
                                    aria-label={`Question ${index + 1}${isAnswered ? ', answered' : ''}${isMarked ? ', marked for review' : ''}${isCurrent ? ', current' : ''}`}
                                    role="listitem"
                                >
                                    {index + 1}
                                    {showGreenDot && <span className="palette-green-dot" aria-hidden="true" />}
                                </button>
                            );
                        })}
                    </div>
                </aside>
            </main>

            {/* Submit Confirmation Modal */}
            {showSubmitModal && (
                <div className="modal-overlay" onClick={() => setShowSubmitModal(false)} role="dialog" aria-modal="true" aria-labelledby="submit-modal-title">
                    <div className="modal" onClick={e => e.stopPropagation()}>
                        <h3 id="submit-modal-title">Submit Test?</h3>
                        <p className="modal-text">You have answered <strong>{answeredCount} of {totalQuestions}</strong> questions.</p>
                        <p className="modal-text">{markedCount} {markedCount === 1 ? 'is' : 'are'} marked for review.</p>
                        <div className="modal-actions">
                            <button onClick={() => setShowSubmitModal(false)} className="btn btn-secondary">
                                Cancel
                            </button>
                            <button onClick={() => { setShowSubmitModal(false); handleSubmit(); }} className="btn btn-primary" disabled={submitted}>
                                {submitted ? 'Submitting...' : 'Yes, Submit'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Focus Warning Modal */}
            {showFocusModal && (
                <div className="modal-overlay" onClick={() => setShowFocusModal(false)} role="dialog" aria-modal="true" aria-labelledby="focus-modal-title">
                    <div className="modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-icon warning" aria-hidden="true">
                            <AlertTriangle className="icon-lg" />
                        </div>
                        <h3 id="focus-modal-title">You left the test page</h3>
                        {focusModalCountRef.current <= 3 ? (
                            <p className="modal-text">Warning {focusModalCountRef.current} of 3. Leaving the test page is recorded and can be reviewed by your teacher.</p>
                        ) : (
                            <p className="modal-text">Warning {focusModalCountRef.current}: leaving the test page again is recorded.</p>
                        )}
                        <div className="modal-actions">
                            <button onClick={() => setShowFocusModal(false)} className="btn btn-primary">
                                OK, continue
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}