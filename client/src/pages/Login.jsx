// Login Page: handles user login
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import { BookOpen, Clock, TrendingUp } from 'lucide-react';

export default function Login() {
    const navigate = useNavigate();
    const [form, setForm] = useState({ email: '', password: '' });
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const handleChange = (e) => {
        setForm({ ...form, [e.target.name]: e.target.value });
        setError('');
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (!form.email || !form.password) {
            return setError('Email and password are required');
        }

        setLoading(true);
        try {
            // Send login request to backend
            const res = await api.post('/auth/login', {
                email: form.email,
                password: form.password
            });

            // Save token and user to localStorage
            localStorage.setItem('token', res.data.token);
            localStorage.setItem('user', JSON.stringify(res.data.user));

            // Redirect based on role
            if (res.data.user.role === 'admin') {
                navigate('/admin');
            } else {
                navigate('/dashboard');
            }
        } catch (err) {
            // Show backend error message (e.g., "Invalid email or password")
            setError(err.response?.data?.message || 'Login failed');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="auth-page">
            <div className="auth-card">
                {/* Header with logo and tagline */}
                <div className="auth-header">
                    <div className="auth-logo">
                        <svg className="auth-logo-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                        </svg>
                        <span>QuizPulse</span>
                    </div>
                    <p className="auth-tagline">Practice. Time yourself. Improve.</p>
                </div>

                <h2 className="auth-title">Welcome back</h2>

                {/* Error alert */}
                {error && (
                    <div className="alert alert-error" role="alert">
                        <svg className="icon-sm flex-shrink-0 mt-0-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                            <circle cx="12" cy="12" r="10" />
                            <line x1="15" y1="9" x2="9" y2="15" />
                            <line x1="9" y1="9" x2="15" y2="15" />
                        </svg>
                        <span>{error}</span>
                    </div>
                )}

                {/* Login Form */}
                <form onSubmit={handleSubmit} className="auth-form">
                    <div className="form-group">
                        <label htmlFor="email" className="label">Email</label>
                        <input
                            type="email"
                            id="email"
                            name="email"
                            value={form.email}
                            onChange={handleChange}
                            placeholder="you@example.com"
                            required
                            className="input"
                            autoComplete="email"
                            disabled={loading}
                        />
                    </div>
                    <div className="form-group">
                        <label htmlFor="password" className="label">Password</label>
                        <input
                            type="password"
                            id="password"
                            name="password"
                            value={form.password}
                            onChange={handleChange}
                            placeholder="Password"
                            required
                            className="input"
                            autoComplete="current-password"
                            disabled={loading}
                        />
                    </div>
                    <button type="submit" disabled={loading} className="btn btn-primary btn-lg">
                        {loading ? 'Logging in...' : 'Login'}
                    </button>
                </form>

                {/* Link to register */}
                <p className="auth-footer">
                    Don't have an account? <Link to="/register">Register</Link>
                </p>
            </div>
        </div>
    );
}