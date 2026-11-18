// Student Dashboard: placeholder page showing welcome and logout
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function Dashboard() {
    const navigate = useNavigate();
    const [user, setUser] = useState(null);

    useEffect(() => {
        // Load user from localStorage
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
            setUser(JSON.parse(storedUser));
        } else {
            // No user found, redirect to login
            navigate('/login');
        }
    }, [navigate]);

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    if (!user) return <div>Loading...</div>;

    return (
        <div className="dashboard-container">
            <div className="dashboard-card">
                <h2>Student Dashboard</h2>
                <p className="welcome">Welcome, <strong>{user.name}</strong>!</p>
                <p>Your role: <span className="role-badge student">{user.role}</span></p>
                <hr />
                <p>This is your student dashboard.</p>
                <p>Features coming soon:</p>
                <ul>
                    <li>Available Tests</li>
                    <li>My Attempts & Results</li>
                    <li>Statistics & Analytics</li>
                </ul>
                <button onClick={handleLogout} className="btn-secondary">Logout</button>
            </div>
        </div>
    );
}