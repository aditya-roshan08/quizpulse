// Navbar component for logged-in pages
// Shows QuizPulse logo, user name, role badge, and logout button

import { Link, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';

export default function Navbar({ onLogout }) {
    const navigate = useNavigate();

    // Get user from localStorage
    const userStr = localStorage.getItem('user');
    const user = userStr ? JSON.parse(userStr) : null;

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        if (onLogout) {
            onLogout();
        } else {
            navigate('/login');
        }
    };

    if (!user) return null;

    // Role badge colors
    const roleBadgeClass = user.role === 'admin'
        ? 'badge-warning'
        : 'badge-primary';

    const roleLabel = user.role === 'admin' ? 'Admin' : 'Student';

    return (
        <nav className="navbar" role="navigation" aria-label="Main navigation">
            <div className="navbar-inner">
                {/* Brand / Logo */}
                <Link to={user.role === 'admin' ? '/admin' : '/dashboard'} className="navbar-brand" aria-label="QuizPulse Home">
                    <svg className="navbar-brand-icon icon-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                        <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                    </svg>
                    <span>QuizPulse</span>
                </Link>

                {/* User info and logout */}
                <div className="navbar-user">
                    <div className="navbar-user-info">
                        <span className="navbar-user-name">{user.name}</span>
                        <span className={`badge ${roleBadgeClass}`}>{roleLabel}</span>
                    </div>
                    <button
                        onClick={handleLogout}
                        className="btn btn-secondary btn-sm"
                        aria-label="Log out"
                    >
                        <LogOut className="icon-sm" aria-hidden="true" />
                        <span>Logout</span>
                    </button>
                </div>
            </div>
        </nav>
    );
}