// ProtectedRoute: wrapper that checks auth and role before rendering
import { Navigate, useLocation } from 'react-router-dom';

// ProtectedRoute component
// - If no token: redirect to /login
// - If requireAdmin=true and user is not admin: redirect to /dashboard
// - Otherwise render children
export default function ProtectedRoute({ children, requireAdmin = false }) {
    const location = useLocation();

    // Get token and user from localStorage
    const token = localStorage.getItem('token');
    const userStr = localStorage.getItem('user');
    const user = userStr ? JSON.parse(userStr) : null;

    // No token -> redirect to login with current location as state
    if (!token || !user) {
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    // Require admin but user is not admin -> redirect to student dashboard
    if (requireAdmin && user.role !== 'admin') {
        return <Navigate to="/dashboard" replace />;
    }

    // All checks passed - render children
    return children;
}