// Test Page: Real test-taking UI with question palette, navigation, and auto-save
import { useEffect, useState, useCallback } from 'react';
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

    // Fetch attempt details (includes questions + saved answers) on mount
    useEffect(() => {
        const fetchAttempt = async () => {
            try {
                const res = await api.get(`/attempts/${attemptId}`);
                setData(res.data);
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
                        setError(`${msg}. This attempt has already been submitted.`);
                    } else if (timeExpired) {
                        setError(`${msg}. Time has expired.`);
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
    }, [attemptId]);

    // Save current index to sessionStorage whenever it changes
    useEffect(() => {
        if (data) {
            sessionStorage.setItem(`attempt_${attemptId}_index`, currentIndex.toString());
        }
    }, [currentIndex, attemptId, data]);

    // Optimistic update helper: update data.answers locally immediately
    const updateAnswerOptimistic = useCallback((q_id, selected_option, is_marked) => {
        setData(prev => {
            if (!prev) return prev;
            // Ensure q_id key is string for consistent lookup (JS object keys are strings)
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

        // Capture previous state for potential rollback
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
            // Clear saved status after 2 seconds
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

    // Handlers for student actions on a question
    const handleOptionSelect = (q_id, option) => {
        // Find current saved answer to preserve is_marked
        const saved = data?.answers?.[String(q_id)] || {};
        saveAnswer(q_id, option, saved.is_marked || false);
    };

    const handleMarkToggle = (q_id) => {
        const saved = data?.answers?.[String(q_id)] || {};
        const newMarked = !saved.is_marked;
        saveAnswer(q_id, saved.selected_option || null, newMarked);
    };

    const handleClear = (q_id) => {
        const saved = data?.answers?.[String(q_id)] || {};
        saveAnswer(q_id, null, saved.is_marked || false);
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
                if (ans?.is_marked) marked++; // marked but not answered
            }
        });
        return { answered, marked, notAnswered };
    };

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    // Render helpers
    const currentQuestion = data?.questions?.[currentIndex];
    const summary = getSummary();

    if (loading) return <div className="loading">Loading test...</div>;
    if (error) return (
        <div className="dashboard-container">
            <div className="dashboard-card">
                <div className="message error">{error}</div>
                <button onClick={() => navigate('/dashboard')} className="btn-secondary">Back to Dashboard</button>
            </div>
        </div>
    );
    if (!data || !data.questions?.length) return <div className="loading">No questions found</div>;

    return (
        <div className="test-page">
            {/* Header */}
            <header className="test-header">
                <div className="test-title-area">
                    <h2>{data.test_title}</h2>
                    <span className="timer-placeholder">Timer: coming next</span>
                </div>
                <div className="test-meta">
                    <span>Q{currentIndex + 1} of {data.questions.length}</span>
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
                                        return (
                                            <label key={opt} className={`option-radio ${saved?.is_marked ? 'marked' : ''}`}>
                                                <input
                                                    type="radio"
                                                    name={`q_${currentQuestion.q_id}`}
                                                    value={opt}
                                                    checked={isSelected}
                                                    onChange={() => handleOptionSelect(currentQuestion.q_id, opt)}
                                                    disabled={saving}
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
                                <button onClick={goPrev} disabled={currentIndex === 0} className="btn-secondary btn-sm">
                                    ← Previous
                                </button>
                                <button
                                    onClick={() => handleMarkToggle(currentQuestion.q_id)}
                                    className={`btn-secondary btn-sm ${data.answers?.[String(currentQuestion.q_id)]?.is_marked ? 'active' : ''}`}
                                    aria-pressed={data.answers?.[String(currentQuestion.q_id)]?.is_marked}
                                >
                                    {data.answers?.[String(currentQuestion.q_id)]?.is_marked ? '✓ Marked for Review' : 'Mark for Review'}
                                </button>
                                <button
                                    onClick={() => handleClear(currentQuestion.q_id)}
                                    disabled={!data.answers?.[String(currentQuestion.q_id)]?.selected_option}
                                    className="btn-secondary btn-sm"
                                >
                                    Clear Answer
                                </button>
                                <button onClick={goNext} disabled={currentIndex === data.questions.length - 1} className="btn-primary btn-sm">
                                    Next →
                                </button>
                            </div>
                        </article>
                    )}

                    {/* Summary line */}
                    <div className="test-summary">
                        <span>Answered: <strong>{summary.answered}</strong></span>
                        <span>Marked: <strong>{summary.marked}</strong></span>
                        <span>Not Answered: <strong>{summary.notAnswered}</strong></span>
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
                    {saveStatus === 'error' && `Error: ${saveError}`}
                </div>
            )}
        </div>
    );
}