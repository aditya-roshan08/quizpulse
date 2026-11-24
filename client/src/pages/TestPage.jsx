// Test Page: fetches attempt details from API
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../api';

export default function TestPage() {
    const { attemptId } = useParams();
    const navigate = useNavigate();
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Fetch attempt details from API on mount
    useEffect(() => {
        const fetchAttempt = async () => {
            try {
                const res = await api.get(`/attempts/${attemptId}`);
                setData(res.data);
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
                </div>

                <hr style={{ margin: '20px 0' }} />

                <p><em>Test page placeholder. Real test UI (question palette, timer, navigation) comes next.</em></p>
                <button onClick={() => navigate('/dashboard')} className="btn-secondary">Back to Dashboard</button>
            </div>
        </div>
    );
}