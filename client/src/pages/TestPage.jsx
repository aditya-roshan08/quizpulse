// Test Page: Real test-taking UI with timer, question palette, navigation, auto-save, and submit
import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api, { API_BASE_URL } from '../api';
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
    const secondsRemainingRef = useRef(null); // Ref for useCallback dependencies
    const [timerColor, setTimerColor] = useState('normal'); // 'normal' | 'warning' | 'danger'
    const [submitted, setSubmitted] = useState(false); // Prevent double submit (used in render)
    const timerIntervalRef = useRef(null);
    const syncIntervalRef = useRef(null);
    const autoSubmittedRef = useRef(false); // Prevent double auto-submit

    // Submit confirmation modal
    const [showSubmitModal, setShowSubmitModal] = useState(false);

    // Exam rules from server
    const [leaveLimit, setLeaveLimit] = useState(1);

    // Focus/leave page tracking
    const [focusEventCount, setFocusEventCount] = useState(0);
    const [showFocusModal, setShowFocusModal] = useState(false);
    const focusModalCountRef = useRef(0);
    const awayStartRef = useRef(null);
    const isAwayRef = useRef(false);
    const episodeSourceRef = useRef(null);
    const blurTimeoutRef = useRef(null);
    const wasBlurredRef = useRef(false);
    const pendingEpisodeRef = useRef(false); // Track if we sent event but haven't shown modal

    // Idle tracking (inactivity rule)
    const [idleTimeoutSeconds, setIdleTimeoutSeconds] = useState(0);
    const [idleWarning, setIdleWarning] = useState(null); // { countdown: number } or null
    const idleTimerRef = useRef(null);
    const idleWarningTimerRef = useRef(null);
    const lastActivityRef = useRef(Date.now());
    const idleWarningSentRef = useRef(false);
    const idleTimeoutSentRef = useRef(false);
    const activityDebounceRef = useRef(null);
    const idleTimerInitializedRef = useRef(false); // Track if idle timer has been initialized

    // Auto-submit when timer reaches 0
    const handleAutoSubmit = useCallback(async () => {
        if (submitted) return;
        setSubmitted(true);

        if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
        if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
        // idleTimerRef and idleWarningTimerRef are disabled per requirements

        setSaveStatus('saving');
        setSaveError('Time is up! Submitting...');

        try {
            await api.post(`/attempts/${attemptId}/submit`);
            navigate(`/result/${attemptId}`);
        } catch (err) {
            console.error('Auto-submit failed:', err);
            navigate(`/result/${attemptId}`);
        }
    }, [attemptId, navigate, submitted]);

    // Send event to server with keepalive (sent at episode START)
    const sendEvent = useCallback(async (type, awaySeconds = 0) => {
        if (autoSubmittedRef.current) return null;
        try {
            const token = localStorage.getItem('token');
            const response = await fetch(`${API_BASE_URL}/attempts/${attemptId}/events`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ type, away_seconds: awaySeconds }),
                keepalive: type === 'left_page' || type === 'idle_timeout' // Keepalive for left_page and idle_timeout
            });
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.message || 'Event failed');
            }
            return data;
        } catch (err) {
            console.error(`Failed to send ${type} event:`, err);
            return null;
        }
    }, [attemptId]);

    // Handle the response from sending left_page event at episode START
    const handleLeftPageResponse = useCallback(async (result) => {
        if (!result) return;

        if (result.auto_submitted) {
            autoSubmittedRef.current = true;
            if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
            if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
            // idleTimerRef and idleWarningTimerRef disabled per requirements

            // Show auto-submit overlay immediately (works in background tab)
            setSaveStatus('saving');
            setSaveError('You left the test page. Submitting automatically...');
            setTimeout(() => navigate(`/result/${attemptId}`), 1000);
            return;
        }

        // Not auto-submitted: store count, mark that we need to show modal on return
        setFocusEventCount(result.count);
        focusModalCountRef.current = result.count;
        pendingEpisodeRef.current = true;
    }, [attemptId, navigate]);

    // Send left_page event at episode START
    const sendLeftPageEvent = useCallback(async () => {
        // Don't send if already auto-submitted, submitted, or no timer yet
        if (autoSubmittedRef.current || submitted || secondsRemaining === null || secondsRemaining <= 0) return;
        if (showSubmitModal) return; // Don't record while submit modal is open

        const result = await sendEvent('left_page', 0);
        await handleLeftPageResponse(result);
    }, [autoSubmittedRef, submitted, secondsRemaining, showSubmitModal, sendEvent, handleLeftPageResponse]);

    // Handle idle event responses (idle_warning or idle_timeout)
    const handleIdleEventResponse = useCallback(async (type, result) => {
        if (!result) return;

        if (type === 'idle_warning') {
            // Server acknowledged the warning event
            // We already started the countdown locally, nothing else needed
            return;
        }

        if (type === 'idle_timeout') {
            if (result.auto_submitted) {
                idleTimeoutSentRef.current = true;
                autoSubmittedRef.current = true;
                if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
                if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
                if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
                if (idleWarningTimerRef.current) clearInterval(idleWarningTimerRef.current);

                // Show auto-submit overlay immediately (works in background tab)
                setSaveStatus('saving');
                setSaveError('No activity detected. Your test was submitted automatically.');
                setTimeout(() => navigate(`/result/${attemptId}`), 1000);
            }
            return;
        }
    }, [attemptId, navigate]);

    // Handle visibility change (tab switch, minimize) - PRIMARY detector
    // Sends left_page event at episode START (when page becomes hidden)
    const handleVisibilityChange = useCallback(() => {
        if (showSubmitModal || autoSubmittedRef.current || submitted || secondsRemainingRef.current === null || secondsRemainingRef.current <= 0) {
            return;
        }

        if (document.hidden) {
            // Page became hidden - start away episode, send event NOW
            if (!isAwayRef.current && episodeSourceRef.current !== 'blur') {
                isAwayRef.current = true;
                awayStartRef.current = Date.now();
                episodeSourceRef.current = 'visibility';
                // Send event immediately at episode start (with keepalive)
                sendLeftPageEvent();
            }
        } else {
            // Page became visible - end away episode
            if (isAwayRef.current && episodeSourceRef.current === 'visibility') {
                isAwayRef.current = false;
                awayStartRef.current = null;
                episodeSourceRef.current = null;
                // If we sent event and it wasn't auto-submitted, show modal now
                if (pendingEpisodeRef.current) {
                    pendingEpisodeRef.current = false;
                    setShowFocusModal(true);
                }
            }
        }
    }, [showSubmitModal, submitted, autoSubmittedRef, sendLeftPageEvent]);

    // Handle window blur (BACKUP detector)
    // Starts away episode after 1500ms blur (ignores quick blurs from browser buttons)
    const handleBlur = useCallback(() => {
        if (showSubmitModal || autoSubmittedRef.current || submitted || secondsRemainingRef.current === null || secondsRemainingRef.current <= 0) {
            return;
        }

        // Only start if not already away AND visibilitychange isn't tracking
        if (!isAwayRef.current && episodeSourceRef.current !== 'visibility') {
            // Wait 1500ms to ignore quick blur from browser buttons
            blurTimeoutRef.current = setTimeout(() => {
                if (!isAwayRef.current && episodeSourceRef.current !== 'visibility') {
                    isAwayRef.current = true;
                    awayStartRef.current = Date.now();
                    episodeSourceRef.current = 'blur';
                    wasBlurredRef.current = true;
                    // Send event at episode start (after 1500ms threshold)
                    sendLeftPageEvent();
                }
            }, 1500);
        }
    }, [showSubmitModal, submitted, autoSubmittedRef, sendLeftPageEvent]);

    const handleFocus = useCallback(() => {
        if (showSubmitModal || autoSubmittedRef.current || submitted || secondsRemainingRef.current === null || secondsRemainingRef.current <= 0) {
            return;
        }

        // Clear any pending blur timeout
        if (blurTimeoutRef.current) {
            clearTimeout(blurTimeoutRef.current);
            blurTimeoutRef.current = null;
        }

        // Only end if we started this episode via blur (and it passed the 1500ms threshold)
        if (isAwayRef.current && awayStartRef.current && episodeSourceRef.current === 'blur' && wasBlurredRef.current) {
            isAwayRef.current = false;
            awayStartRef.current = null;
            episodeSourceRef.current = null;
            wasBlurredRef.current = false;
            // If we sent event and it wasn't auto-submitted, show modal now
            if (pendingEpisodeRef.current) {
                pendingEpisodeRef.current = false;
                setShowFocusModal(true);
            }
        } else if (!wasBlurredRef.current) {
            // Quick blur (< 1500ms) - ignore
            wasBlurredRef.current = false;
        }
    }, [showSubmitModal, submitted, autoSubmittedRef]);

    // Ref for handleActivity to avoid dependency issues
    const handleActivityRef = useRef(null);

    // Handle user activity - resets idle timer, hides warning banner
    const handleActivity = useCallback(() => {
        // Don't track activity if:
        // - Already auto-submitted
        // - Submitted manually
        // - No timer loaded yet
        // - Test time expired
        // - Submit modal is open
        // - Focus modal is open
        // - Auto-submit overlay is showing (idle or left_page)
        // - Idle timeout is disabled (0)
        if (
            autoSubmittedRef.current ||
            submitted ||
            secondsRemainingRef.current === null ||
            secondsRemainingRef.current <= 0 ||
            showSubmitModal ||
            showFocusModal ||
            idleTimeoutSeconds === 0
        ) {
            return;
        }

        const now = Date.now();
        // Debounce: at most once per 500ms
        if (activityDebounceRef.current && now - activityDebounceRef.current < 500) {
            return;
        }
        activityDebounceRef.current = now;
        lastActivityRef.current = now;

        // If warning banner is showing, hide it and reset
        if (idleWarning) {
            setIdleWarning(null);
            idleWarningSentRef.current = false;
            if (idleWarningTimerRef.current) {
                clearInterval(idleWarningTimerRef.current);
                idleWarningTimerRef.current = null;
            }
        }

        // Restart the idle timer
        if (idleTimerRef.current) {
            clearTimeout(idleTimerRef.current);
        }
        idleTimerRef.current = setTimeout(() => {
            // Idle threshold reached: show warning banner and send idle_warning event
            const countdown = 10;
            setIdleWarning({ countdown });
            idleWarningSentRef.current = false; // Will send event when banner shows
        }, (idleTimeoutSeconds - 10) * 1000);
    }, [idleWarning, idleTimeoutSeconds, submitted, showSubmitModal, showFocusModal, autoSubmittedRef]);

    // Keep handleActivityRef updated AND add/remove event listeners
    useEffect(() => {
        handleActivityRef.current = handleActivity;

        const activityEvents = ['mousemove', 'mousedown', 'pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll', 'click'];
        activityEvents.forEach(event => {
            window.addEventListener(event, handleActivityRef.current, { passive: true });
        });

        return () => {
            activityEvents.forEach(event => {
                window.removeEventListener(event, handleActivityRef.current, { passive: true });
            });
        };
    }, [handleActivity]);

    // Attach/detach focus/blur and visibilitychange listeners
    useEffect(() => {
        if (secondsRemainingRef.current === null) return;

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('blur', handleBlur);
        window.addEventListener('focus', handleFocus);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('blur', handleBlur);
            window.removeEventListener('focus', handleFocus);
            if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
        };
    }, [handleVisibilityChange, handleBlur, handleFocus]);

    // Idle tracking: initialize idle timer on mount (only once)
    useEffect(() => {
        if (secondsRemainingRef.current === null || idleTimeoutSeconds === 0) return;

        // Initialize idle timer on mount (only once)
        if (!idleTimerInitializedRef.current) {
            idleTimerInitializedRef.current = true;
            if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
            const delay = (idleTimeoutSeconds - 10) * 1000;
            idleTimerRef.current = setTimeout(() => {
                const countdown = 10;
                setIdleWarning({ countdown });
                idleWarningSentRef.current = false;
            }, delay);
        }

        return () => {
            if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        };
    }, [idleTimeoutSeconds]);

    // Idle warning countdown (updates the banner every second) - uses ref-based countdown for fake clock compatibility
    useEffect(() => {
        if (!idleWarning) {
            if (idleWarningTimerRef.current) {
                clearTimeout(idleWarningTimerRef.current);
                idleWarningTimerRef.current = null;
            }
            return;
        }

        // Send idle_warning event exactly once when banner first appears
        if (!idleWarningSentRef.current) {
            idleWarningSentRef.current = true;
            console.log('[Idle] Sending idle_warning event');
            sendEvent('idle_warning', 0).then(result => handleIdleEventResponse('idle_warning', result));
        }

        // Use a ref to track countdown for fake clock compatibility
        const countdownRef = { current: idleWarning.countdown };

        const tick = () => {
            countdownRef.current -= 1;
            const nextCountdown = countdownRef.current;

            if (nextCountdown <= 0) {
                // Countdown reached 0: send idle_timeout event
                if (!idleTimeoutSentRef.current) {
                    idleTimeoutSentRef.current = true;
                    sendEvent('idle_timeout', 0).then(result => handleIdleEventResponse('idle_timeout', result));
                }
                setIdleWarning(null);
                return;
            }

            // Update state with new countdown
            setIdleWarning({ countdown: nextCountdown });

            // Schedule next tick
            if (idleWarningTimerRef.current) {
                clearTimeout(idleWarningTimerRef.current);
            }
            idleWarningTimerRef.current = setTimeout(tick, 1000);
        };

        // Start the countdown
        console.log('[Idle] Starting countdown from', idleWarning.countdown);
        idleWarningTimerRef.current = setTimeout(tick, 1000);

        return () => {
            if (idleWarningTimerRef.current) {
                clearTimeout(idleWarningTimerRef.current);
                idleWarningTimerRef.current = null;
            }
        };
    }, [idleWarning, sendEvent, handleIdleEventResponse]);

    // Pause idle timer when page is hidden (leave rule covers hidden state)
    useEffect(() => {
        if (secondsRemainingRef.current === null || idleTimeoutSeconds === 0) return;

        const handleVisibilityChangeIdle = () => {
            if (document.hidden) {
                // Page hidden: clear idle timer, don't count time while hidden
                if (idleTimerRef.current) {
                    clearTimeout(idleTimerRef.current);
                    idleTimerRef.current = null;
                }
                // Also hide warning banner if showing
                if (idleWarning) {
                    setIdleWarning(null);
                    idleWarningSentRef.current = false;
                    if (idleWarningTimerRef.current) {
                        clearTimeout(idleWarningTimerRef.current);
                        idleWarningTimerRef.current = null;
                    }
                }
            } else {
                // Page visible again: restart idle timer
                if (!autoSubmittedRef.current && !submitted && secondsRemainingRef.current > 0 && !showSubmitModal && !showFocusModal) {
                    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
                    idleTimerRef.current = setTimeout(() => {
                        const countdown = 10;
                        setIdleWarning({ countdown });
                        idleWarningSentRef.current = false;
                    }, (idleTimeoutSeconds - 10) * 1000);
                }
            }
        };

        document.addEventListener('visibilitychange', handleVisibilityChangeIdle);
        return () => document.removeEventListener('visibilitychange', handleVisibilityChangeIdle);
    }, [idleTimeoutSeconds, idleWarning, autoSubmittedRef, submitted, showSubmitModal, showFocusModal]);

    // Pause idle timer when submit modal or focus modal opens
    useEffect(() => {
        if (secondsRemainingRef.current === null || idleTimeoutSeconds === 0) return;

        if (showSubmitModal || showFocusModal) {
            // Modal opened: clear idle timer and hide warning banner
            if (idleTimerRef.current) {
                clearTimeout(idleTimerRef.current);
                idleTimerRef.current = null;
            }
            if (idleWarning) {
                setIdleWarning(null);
                idleWarningSentRef.current = false;
                if (idleWarningTimerRef.current) {
                    clearTimeout(idleWarningTimerRef.current);
                    idleWarningTimerRef.current = null;
                }
            }
        } else if (!autoSubmittedRef.current && !submitted && secondsRemainingRef.current > 0) {
            // Modal closed: restart idle timer
            if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
            idleTimerRef.current = setTimeout(() => {
                const countdown = 10;
                setIdleWarning({ countdown });
                idleWarningSentRef.current = false;
            }, (idleTimeoutSeconds - 10) * 1000);
        }
    }, [showSubmitModal, showFocusModal, idleTimeoutSeconds, idleWarning, autoSubmittedRef, submitted]);

    // Fetch attempt details on mount
    useEffect(() => {
        const fetchAttempt = async () => {
            try {
                const res = await api.get(`/attempts/${attemptId}`);

                // Handle auto-submitted response
                if (res.data.auto_submitted) {
                    navigate(`/result/${attemptId}`);
                    return;
                }

                setData(res.data);
                const secs = Math.max(0, Number(res.data.seconds_remaining) || 0);
                setSecondsRemaining(secs);
                secondsRemainingRef.current = secs;
                setLeaveLimit(res.data.leave_limit ?? 1);
                setIdleTimeoutSeconds(res.data.idle_timeout_seconds ?? 0);
                setFocusEventCount(res.data.left_count ?? 0);
                focusModalCountRef.current = res.data.left_count ?? 0;

                const savedIndex = sessionStorage.getItem(`attempt_${attemptId}_index`);
                if (savedIndex !== null) {
                    setCurrentIndex(parseInt(savedIndex, 10));
                }
            } catch (err) {
                if (err.response?.status === 404) {
                    setError('Attempt not found');
                } else if (err.response?.status === 403) {
                    setError('Not authorized to view this attempt');
                } else if (err.response?.status === 400) {
                    const msg = err.response?.data?.message || 'Cannot access this attempt';
                    const finished = err.response?.data?.finished;
                    const timeExpired = err.response?.data?.time_expired;
                    if (finished) {
                        navigate(`/result/${attemptId}`);
                        return;
                    } else if (timeExpired) {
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

    // Save current index to sessionStorage
    useEffect(() => {
        if (data) {
            sessionStorage.setItem(`attempt_${attemptId}_index`, currentIndex.toString());
        }
    }, [currentIndex, attemptId, data]);

    // Timer countdown
    useEffect(() => {
        if (secondsRemaining === null) return;

        if (secondsRemaining <= 0) {
            if (!autoSubmittedRef.current) {
                autoSubmittedRef.current = true;
                handleAutoSubmit();
            }
            return;
        }

        timerIntervalRef.current = setInterval(() => {
            setSecondsRemaining(prev => {
                if (prev === null) return prev;
                const next = prev - 1;
                secondsRemainingRef.current = next;
                if (next <= 0) {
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

    // Timer color
    useEffect(() => {
        if (secondsRemaining === null) return;
        if (secondsRemaining <= 60) setTimerColor('danger');
        else if (secondsRemaining <= 300) setTimerColor('warning');
        else setTimerColor('normal');
    }, [secondsRemaining]);

    // Sync with server every 30 seconds
    useEffect(() => {
        if (secondsRemaining === null) return;

        syncIntervalRef.current = setInterval(async () => {
            if (secondsRemaining <= 0 || submitted) return;
            try {
                const res = await api.get(`/attempts/${attemptId}`);

                if (res.data.auto_submitted) {
                    if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
                    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
                    navigate(`/result/${attemptId}`);
                    return;
                }

                const serverSecs = Math.max(0, Number(res.data.seconds_remaining) || 0);
                if (Math.abs(serverSecs - secondsRemaining) > 2) {
                    setSecondsRemaining(serverSecs);
                    secondsRemainingRef.current = serverSecs;
                }
                setData(res.data);
                setFocusEventCount(res.data.left_count ?? 0);
                focusModalCountRef.current = res.data.left_count ?? 0;
            } catch (err) {
                console.warn('Timer sync failed:', err.message);
            }
        }, 30000);

        return () => {
            if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
        };
    }, [attemptId, secondsRemaining, submitted, navigate]);

    // Re-sync timer when tab becomes visible
    useEffect(() => {
        if (secondsRemaining === null) return;

        const handleVisibilitySync = async () => {
            if (document.visibilityState === 'visible' && !submitted && secondsRemaining > 0) {
                try {
                    const res = await api.get(`/attempts/${attemptId}`);

                    if (res.data.auto_submitted) {
                        if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
                        if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
                        navigate(`/result/${attemptId}`);
                        return;
                    }

                    const serverSecs = Math.max(0, Number(res.data.seconds_remaining) || 0);
                    if (Math.abs(serverSecs - secondsRemaining) > 2) {
                        setSecondsRemaining(serverSecs);
                        secondsRemainingRef.current = serverSecs;
                    }
                    setData(res.data);
                    setFocusEventCount(res.data.left_count ?? 0);
                    focusModalCountRef.current = res.data.left_count ?? 0;
                } catch (err) {
                    console.warn('Visibility sync failed:', err.message);
                }
            }
        };

        document.addEventListener('visibilitychange', handleVisibilitySync);
        return () => document.removeEventListener('visibilitychange', handleVisibilitySync);
    }, [attemptId, secondsRemaining, submitted, navigate]);

    // Optimistic update helpers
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

    const saveAnswer = useCallback(async (q_id, selected_option, is_marked) => {
        if (!data) return;

        const key = String(q_id);
        const previousAnswer = data.answers?.[key] ?? null;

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
            rollbackAnswer(q_id, previousAnswer);
            setSaveStatus('error');
            const msg = err.response?.data?.message || 'Failed to save answer';
            setSaveError(msg);
            setTimeout(() => { setSaveStatus(''); setSaveError(''); }, 3000);
        } finally {
            setSaving(false);
        }
    }, [attemptId, data, updateAnswerOptimistic, rollbackAnswer]);

    const handleSubmit = useCallback(async () => {
        if (submitted) return;
        setSubmitted(true);

        if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
        if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
        // idleTimerRef and idleWarningTimerRef disabled per requirements

        setSaving(true);
        setSaveStatus('saving');

        try {
            await api.post(`/attempts/${attemptId}/submit`);
            navigate(`/result/${attemptId}`);
        } catch (err) {
            console.error('Submit failed:', err);
            navigate(`/result/${attemptId}`);
        } finally {
            setSaving(false);
        }
    }, [attemptId, navigate, submitted]);

    const handleOptionSelect = (q_id, option) => {
        if (secondsRemaining === null || secondsRemaining <= 0) return;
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

    const handleSubmitClick = () => {
        if (secondsRemaining === null || secondsRemaining <= 0) return;
        setShowSubmitModal(true);
    };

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
            if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
            if (idleWarningTimerRef.current) clearInterval(idleWarningTimerRef.current);
            if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
        };
    }, []);

    const formatTime = (secs) => {
        const m = Math.floor(secs / 60).toString().padStart(2, '0');
        const s = (secs % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    };

    const currentQuestion = data?.questions?.[currentIndex];
    const summary = getSummary();
    const totalQuestions = data?.questions?.length || 0;
    const answeredCount = summary.answered;
    const markedCount = summary.marked;
    const progressPercent = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;

    const timerPillClass = secondsRemaining <= 60 ? 'danger' : secondsRemaining <= 300 ? 'warning' : '';

    // Compute leaves left for top bar rule status
    const leavesLeft = leaveLimit > 0 ? leaveLimit - focusEventCount : 0;
    const showRuleStatus = leaveLimit > 0;
    const ruleStatusText = leaveLimit === 1
        ? 'Do not leave this page'
        : leaveLimit > 1
            ? `Leaves left: ${Math.max(0, leavesLeft)}`
            : '';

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

    // Error state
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

    // Wait for timer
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

    // Focus modal text based on leave_limit
    const getFocusModalText = () => {
        const count = focusModalCountRef.current;
        if (leaveLimit === 0) {
            return 'This was recorded and can be reviewed by your teacher.';
        }
        if (count < leaveLimit) {
            return `Leave ${count} of ${leaveLimit}. If you leave ${leaveLimit} times your test is submitted automatically.`;
        }
        return `Warning ${count}: leaving the test page again is recorded.`;
    };

    return (
        <div className="test-page">
            {/* Auto-submit overlay */}
            {autoSubmittedRef.current && secondsRemaining <= 0 && (
                <div className="autosubmit-overlay" role="alert" aria-live="assertive">
                    <div className="spinner" />
                    <h3>Time is up!</h3>
                    <p>Submitting your test automatically...</p>
                </div>
            )}

            {/* Auto-submit overlay for left_page/idle */}
            {autoSubmittedRef.current && secondsRemaining > 0 && (
                <div className="autosubmit-overlay" role="alert" aria-live="assertive">
                    <div className="spinner" />
                    <h3>Test Submitted Automatically</h3>
                    <p>{saveError || 'Your test was submitted automatically.'}</p>
                </div>
            )}

            {/* Sticky Top Bar */}
    <header className="test-topbar">
        <div className="test-topbar-inner">
            <div className="test-topbar-left">
                <h1 className="test-topbar-title">{data.test_title}</h1>
                <span className="badge badge-primary test-topbar-subject">{data.subject}</span>
                {/* Leave rule status - always shown when leave_limit > 0 */}
                {showRuleStatus && (
                    <span className="badge badge-info test-rule-badge ml-2" role="status" aria-live="polite">
                        <AlertTriangle className="icon-xs mr-1" aria-hidden="true" />
                        {ruleStatusText}
                    </span>
                )}
                {/* Focus event badge - shows count when > 0 */}
                {focusEventCount > 0 && (
                    <span className="badge badge-warning test-focus-badge ml-2" role="status" aria-live="polite">
                        <AlertTriangle className="icon-xs mr-1" aria-hidden="true" />
                        {leaveLimit > 0
                            ? `Left page: ${focusEventCount}/${leaveLimit}`
                            : `Left page: ${focusEventCount}`}
                    </span>
                )}
                {/* Inactivity limit status - shows the real limit when idle_timeout_seconds > 0 */}
                {idleTimeoutSeconds > 0 && (
                    <span className="badge badge-info test-idle-badge ml-2" role="status" aria-live="polite">
                        <Clock className="icon-xs mr-1" aria-hidden="true" />
                        Inactivity limit: {idleTimeoutSeconds} s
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
                    disabled={secondsRemaining <= 0 || submitted || autoSubmittedRef.current}
                    className="btn btn-primary"
                    aria-label="Submit test"
                >
                    Submit Test
                </button>
            </div>
        </div>
    </header>

            {/* Idle Warning Banner - shows when user has been inactive for (idle_timeout_seconds - 10) seconds */}
            {idleWarning && (
                <div className="idle-warning-banner" role="alert" aria-live="assertive" aria-atomic="true">
                    <AlertTriangle className="icon-sm mr-2" aria-hidden="true" />
                    <span>
                        No activity detected. Your test will be submitted in {idleWarning.countdown} second{idleWarning.countdown !== 1 ? 's' : ''}.
                        Move the mouse or press a key to continue.
                    </span>
                </div>
            )}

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

            {/* Main Content */}
            <main className="test-content" role="main">
                {/* Question Panel */}
                <section className="question-panel" aria-label="Question">
                    {currentQuestion && (
                        <article className="question-card">
                            <div className="question-card-header">
                                <span className="question-number-badge">Question {currentIndex + 1} of {totalQuestions}</span>
                                <span className="question-marks-badge">{currentQuestion.marks} mark{currentQuestion.marks > 1 ? 's' : ''}</span>
                            </div>

                            <p className="question-text">{currentQuestion.question_text}</p>

                            <div className="options-grid">
                                {['A', 'B', 'C', 'D'].map((opt) => {
                                    const saved = data.answers?.[String(currentQuestion.q_id)];
                                    const isSelected = saved?.selected_option === opt;
                                    const disabled = saving || secondsRemaining === null || secondsRemaining <= 0 || autoSubmittedRef.current;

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

                            <div className="question-footer">
                                <div className="question-nav">
                                    <button
                                        onClick={goPrev}
                                        disabled={currentIndex === 0 || secondsRemaining === null || secondsRemaining <= 0 || autoSubmittedRef.current}
                                        className="btn btn-secondary btn-sm"
                                        aria-label="Previous question"
                                    >
                                        <ChevronLeft className="icon-sm mr-2" aria-hidden="true" />
                                        Previous
                                    </button>

                                    <button
                                        onClick={() => handleMarkToggle(currentQuestion.q_id)}
                                        disabled={secondsRemaining === null || secondsRemaining <= 0 || autoSubmittedRef.current}
                                        className={`btn btn-secondary btn-sm ${data.answers?.[String(currentQuestion.q_id)]?.is_marked ? 'btn-warning' : ''}`}
                                        aria-pressed={data.answers?.[String(currentQuestion.q_id)]?.is_marked}
                                        aria-label={data.answers?.[String(currentQuestion.q_id)]?.is_marked ? 'Unmark for review' : 'Mark for review'}
                                    >
                                        <Flag className={`icon-sm mr-2 ${data.answers?.[String(currentQuestion.q_id)]?.is_marked ? 'fill-current' : ''}`} aria-hidden="true" />
                                        {data.answers?.[String(currentQuestion.q_id)]?.is_marked ? 'Marked for Review' : 'Mark for Review'}
                                    </button>

                                    <button
                                        onClick={() => handleClear(currentQuestion.q_id)}
                                        disabled={!data.answers?.[String(currentQuestion.q_id)]?.selected_option || secondsRemaining === null || secondsRemaining <= 0 || autoSubmittedRef.current}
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
                                            disabled={secondsRemaining === null || secondsRemaining <= 0 || autoSubmittedRef.current}
                                            className="btn btn-primary btn-sm"
                                            aria-label="Next question"
                                        >
                                            Next
                                            <ChevronRight className="icon-sm ml-2" aria-hidden="true" />
                                        </button>
                                    )}
                                </div>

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

                {/* Palette Sidebar */}
                <aside className="palette-sidebar" aria-label="Question palette">
                    <div className="palette-header">
                        <h2 className="palette-title">Question Palette</h2>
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

                    <div className="palette-legend" role="img" aria-label="Palette color legend">
                        <span className="legend-item"><span className="legend-color current"></span> Current Question</span>
                    </div>

                    <div className="palette-grid" role="list" aria-label="Questions">
                        {data.questions.map((q, index) => {
                            const ans = data.answers?.[String(q.q_id)];
                            const isAnswered = !!ans?.selected_option;
                            const isMarked = !!ans?.is_marked;
                            const isCurrent = index === currentIndex;

                            let statusClass = 'not-answered';
                            if (isMarked) statusClass = 'marked';
                            else if (isAnswered) statusClass = 'answered';

                            const className = `palette-btn ${statusClass}${isCurrent ? ' current' : ''}`;
                            const showGreenDot = isCurrent && isAnswered && isMarked;

                            return (
                                <button
                                    key={q.q_id}
                                    onClick={() => goToQuestion(index)}
                                    disabled={secondsRemaining === null || secondsRemaining <= 0 || autoSubmittedRef.current}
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
                            <button onClick={() => { setShowSubmitModal(false); handleSubmit(); }} className="btn btn-primary" disabled={submitted || autoSubmittedRef.current}>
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
                        <p className="modal-text">{getFocusModalText()}</p>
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