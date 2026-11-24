// Test Page: placeholder showing test info from start attempt response
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../api';

export default function TestPage() {
    const { attemptId } = useParams();
    const navigate = useNavigate();
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Fetch attempt details on mount
    useEffect(() => {
        const fetchAttempt = async () => {
            try {
                // We'll use the start API response data passed via navigation state
                // For now, try to get from sessionStorage (set by Dashboard)
                const stored = sessionStorage.getItem(`attempt_${attemptId}`);
                if (stored) {
                    setData(JSON.parse(stored));
                    sessionStorage.removeItem(`attempt_${attemptId}`);
                } else {
                    // Fallback: we could fetch from a GET /attempts/:id endpoint later
                    setError('No attempt data found. Please start the test from the dashboard.');
                }
            } catch (err) {
                setError('Failed to load test');
            } finally {
                setLoading(false);
            }
        };
        fetchAttempt();
    }, [attemptId]);

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    if (loading) return <div className="loading">Loading test...</div>;
    if (error) return (
        <div className="dashboard-container">
            <div className="dashboard-card">
                <div className="message error">{error}</div>
                <button onClick={() => navigate('/dashboard')} className="btn-secondary">Back to Dashboard</button>
            </div>
        </div>
    );
    if (!data) return <div className="loading">Loading...</div>;

    return (
        <div className="dashboard-container">
            <div className="dashboard-card">
                {/* Header */}
                <div className="dashboard-header">
                    <div>
                        <h2>{data.test_title}</h2>
                    </div>
                    <button onClick={handleLogout} className="btn-secondary">Logout</button>
                </div>

                {/* Test Info */}
                <div className="test-info">
                    <p><strong>Questions:</strong> {data.questions?.length || 0}</p>
                    <p><strong>Time remaining:</strong> {data.seconds_remaining} seconds</p>
                    <p><strong>Duration:</strong> {data.duration_min} minutes</p>
                    <p><strong>Attempt ID:</strong> {data.attempt_id}</p>
                    {data.is_resume && <p className="resume-badge">Resuming previous attempt</p>}
                </div>

                <hr style={{ margin: '20px 0' }} />

                <p><em>Test page placeholder. Real test UI (question palette, timer, navigation) comes next.</em></p>
                <button onClick={() => navigate('/dashboard')} className="btn-secondary">Back to Dashboard</button>
            </div>
        </div>
    );
}