// Admin Dashboard: placeholder page showing welcome and logout
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function AdminDashboard() {
    const navigate = useNavigate();
    const [user, setUser] = useState(null);

    useEffect(() => {
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
            const parsedUser = JSON.parse(storedUser);
            // Double-check role is admin
            if (parsedUser.role === 'admin') {
                setUser(parsedUser);
            } else {
                navigate('/dashboard'); // Redirect non-admins
            }
        } else {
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
                <h2>Admin Dashboard</h2>
                <p className="welcome">Welcome, <strong>{user.name}</strong>!</p>
                <p>Your role: <span className="role-badge admin">{user.role}</span></p>
                <hr />
                <p>This is your admin dashboard.</p>
                <p>Features coming soon:</p>
                <ul>
                    <li>Create & Manage Tests</li>
                    <li>Add & Edit Questions</li>
                    <li>View All Attempts & Results</li>
                    <li>User Management</li>
                </ul>
                <button onClick={handleLogout} className="btn-secondary">Logout</button>
            </div>
        </div>
    );
}