// Leaderboard Page: Shows per-test leaderboard with current user's rank
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../api';
import Navbar from '../components/Navbar';
import { Trophy, Award, ChevronDown, User, Clock } from 'lucide-react';

export default function Leaderboard() {
    const { testId } = useParams();
    const navigate = useNavigate();

    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [user, setUser] = useState(null);

    // Load user and fetch leaderboard on mount
    useEffect(() => {
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
            setUser(JSON.parse(storedUser));
            fetchLeaderboard();
        } else {
            navigate('/login');
        }
    }, [navigate, testId]);

    const fetchLeaderboard = async () => {
        try {
            const res = await api.get(`/tests/${testId}/leaderboard`);
            setData(res.data);
            setLoading(false);
        } catch (err) {
            if (err.response?.status === 404) {
                setError('Test not found');
            } else if (err.response?.status === 401) {
                setError('Please log in to view the leaderboard');
            } else if (err.response?.status === 403) {
                setError('Not authorized');
            } else {
                setError('Failed to load leaderboard');
            }
            setLoading(false);
        }
    };

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    // Helper: format seconds as mm:ss
    const formatTime = (seconds) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    // Helper: format score without unnecessary decimals (like Dashboard)
    const formatScore = (score) => {
        const num = Number(score);
        return Number.isInteger(num) ? String(num) : num.toString();
    };

    // Helper: get medal icon/color for rank
    const getMedal = (rank) => {
        if (rank === 1) return { icon: <Trophy className="icon-md text-gold" aria-hidden="true" />, label: 'Gold' };
        if (rank === 2) return { icon: <Award className="icon-md text-silver" aria-hidden="true" />, label: 'Silver' };
        if (rank === 3) return { icon: <Award className="icon-md text-bronze" aria-hidden="true" />, label: 'Bronze' };
        return { icon: <span className="rank-number">{rank}</span>, label: `Rank ${rank}` };
    };

    // Loading state
    if (loading) {
        return (
            <div className="leaderboard-page">
                <Navbar onLogout={handleLogout} />
                <div className="container">
                    <div className="loading">
                        <div className="spinner" />
                        <span className="ml-2">Loading leaderboard...</span>
                    </div>
                </div>
            </div>
        );
    }

    // Error state
    if (error || !data) {
        return (
            <div className="leaderboard-page">
                <Navbar onLogout={handleLogout} />
                <div className="container">
                    <div className="leaderboard-error-card card">
                        <div className="card-body">
                            <div className="alert alert-error" role="alert">
                                {error || 'No leaderboard data'}
                            </div>
                            <button onClick={() => navigate('/dashboard')} className="btn btn-primary">
                                Back to Dashboard
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    const { test, leaderboard, me } = data;
    const isStudent = user?.role === 'student';

    // Empty state: no finished attempts
    const isEmpty = leaderboard.length === 0 && !me;

    return (
        <div className="leaderboard-page">
            {/* Shared Navbar */}
            <Navbar onLogout={handleLogout} />

            <main className="leaderboard-main">
                <div className="container">
                    {/* Header */}
                    <header className="leaderboard-header">
                        <h1 className="leaderboard-title">{test.title}</h1>
                        <span className="badge badge-primary leaderboard-subject">{test.subject}</span>
                    </header>

                    {/* Leaderboard Table Card */}
                    <section className="leaderboard-card card" aria-labelledby="leaderboard-heading">
                        <div className="card-header">
                            <h2 id="leaderboard-heading" className="card-title">Leaderboard</h2>
                        </div>
                        <div className="card-body">
                            {isEmpty ? (
                                <div className="section-empty" role="status">
                                    <svg className="section-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                                        <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                                    </svg>
                                    <h3 className="section-empty-title">No one has completed this test yet</h3>
                                    <p className="section-empty-text">Be the first to finish and claim the top spot!</p>
                                </div>
                            ) : (
                                <>
                                    <div className="leaderboard-table-wrapper" role="region" aria-label="Leaderboard table" tabIndex="0">
                                        <table className="leaderboard-table" role="table">
                                            <thead>
                                                <tr>
                                                    <th scope="col">Rank</th>
                                                    <th scope="col">Student</th>
                                                    <th scope="col">Score</th>
                                                    <th scope="col">Percentage</th>
                                                    <th scope="col">Time</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {leaderboard.map((entry, index) => {
                                                    const isMe = isStudent && me && me.rank === entry.rank && me.name === entry.name && me.score === entry.score;
                                                    const medal = getMedal(entry.rank);
                                                    return (
                                                        <tr
                                                            key={index}
                                                            className={`leaderboard-row ${isMe ? 'current-user' : ''}`}
                                                            aria-label={isMe ? 'Your rank' : ''}
                                                        >
                                                            <td className="rank-cell">
                                                                {medal.icon}
                                                            </td>
                                                            <td className="student-cell">
                                                                <div className="student-info">
                                                                    <User className="icon-sm student-avatar" aria-hidden="true" />
                                                                    <span className={isMe ? 'student-name current-user-name' : 'student-name'}>{entry.name}</span>
                                                                    {isMe && <span className="you-badge">You</span>}
                                                                </div>
                                                            </td>
                                                            <td className="score-cell">
                                                                <span className={isMe ? 'current-user-score' : ''}>
                                                                    {formatScore(entry.score)} / {formatScore(entry.total_marks)}
                                                                </span>
                                                            </td>
                                                            <td className="percentage-cell">
                                                                <span className={`percentage-badge ${entry.percentage >= 60 ? 'success' : entry.percentage >= 40 ? 'warning' : 'danger'}`}>
                                                                    {entry.percentage}%
                                                                </span>
                                                            </td>
                                                            <td className="time-cell">
                                                                <span className={isMe ? 'current-user-time' : ''}>
                                                                    <Clock className="icon-xs time-icon" aria-hidden="true" />
                                                                    {formatTime(entry.time_seconds)}
                                                                </span>
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* Current user's row if outside top 10 */}
                                    {isStudent && me && !leaderboard.some(e => e.rank === me.rank && e.name === me.name && e.score === me.score) && (
                                        <div className="leaderboard-me-section">
                                            <div className="leaderboard-separator" role="separator" aria-label="Separator">
                                                <span>...</span>
                                            </div>
                                            <div className="leaderboard-me-row current-user" role="row" aria-label="Your rank">
                                                <div className="rank-cell">
                                                    <span className="rank-number">{me.rank}</span>
                                                </div>
                                                <div className="student-cell">
                                                    <div className="student-info">
                                                        <User className="icon-sm student-avatar" aria-hidden="true" />
                                                        <span className="student-name current-user-name">{me.name}</span>
                                                        <span className="you-badge">You</span>
                                                    </div>
                                                </div>
                                                <div className="score-cell">
                                                    <span className="current-user-score">{formatScore(me.score)} / {formatScore(me.total_marks)}</span>
                                                </div>
                                                <div className="percentage-cell">
                                                    <span className={`percentage-badge ${me.percentage >= 60 ? 'success' : me.percentage >= 40 ? 'warning' : 'danger'} current-user-percentage`}>
                                                        {me.percentage}%
                                                    </span>
                                                </div>
                                                <div className="time-cell">
                                                    <span className="current-user-time">
                                                        <Clock className="icon-xs time-icon" aria-hidden="true" />
                                                        {formatTime(me.time_seconds)}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Current user has no finished attempt */}
                                    {isStudent && !me && (
                                        <div className="leaderboard-me-section no-attempt">
                                            <div className="leaderboard-separator" role="separator" aria-label="Separator">
                                                <span>...</span>
                                            </div>
                                            <div className="leaderboard-me-row" role="row">
                                                <div className="rank-cell">
                                                    <span className="rank-number">—</span>
                                                </div>
                                                <div className="student-cell">
                                                    <div className="student-info">
                                                        <User className="icon-sm student-avatar" aria-hidden="true" />
                                                        <span className="student-name">{user.name}</span>
                                                        <span className="you-badge">You</span>
                                                    </div>
                                                </div>
                                                <div className="score-cell">—</div>
                                                <div className="percentage-cell">—</div>
                                                <div className="time-cell">No attempt yet</div>
                                            </div>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    </section>

                    {/* Back to Dashboard Button */}
                    <div className="leaderboard-footer">
                        <button onClick={() => navigate('/dashboard')} className="btn btn-secondary">
                            <ChevronDown className="icon-sm mr-2" aria-hidden="true" />
                            Back to Dashboard
                        </button>
                    </div>
                </div>
            </main>
        </div>
    );
}