// Main App component with routing
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import AdminDashboard from './pages/AdminDashboard';
import ManageQuestions from './pages/ManageQuestions';
import TestPage from './pages/TestPage';
import ResultPage from './pages/ResultPage';
import Leaderboard from './pages/Leaderboard';
import InstructionsPage from './pages/InstructionsPage';
// Styles imported in main.jsx (theme.css)

function App() {
    return (
        <BrowserRouter>
            <Routes>
                {/* Public routes */}
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />

                {/* Protected student route */}
                <Route
                    path="/dashboard"
                    element={
                        <ProtectedRoute>
                            <Dashboard />
                        </ProtectedRoute>
                    }
                />

                {/* Instructions page - before test/:attemptId to avoid conflict */}
                <Route
                    path="/tests/:testId/instructions"
                    element={
                        <ProtectedRoute>
                            <InstructionsPage />
                        </ProtectedRoute>
                    }
                />

                {/* Protected student test page */}
                <Route
                    path="/test/:attemptId"
                    element={
                        <ProtectedRoute>
                            <TestPage />
                        </ProtectedRoute>
                    }
                />

                {/* Protected student result page */}
                <Route
                    path="/result/:attemptId"
                    element={
                        <ProtectedRoute>
                            <ResultPage />
                        </ProtectedRoute>
                    }
                />

                {/* Protected student leaderboard page */}
                <Route
                    path="/leaderboard/:testId"
                    element={
                        <ProtectedRoute>
                            <Leaderboard />
                        </ProtectedRoute>
                    }
                />

                {/* Protected admin routes (requireAdmin=true) */}
                <Route
                    path="/admin"
                    element={
                        <ProtectedRoute requireAdmin>
                            <AdminDashboard />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/admin/tests/:id"
                    element={
                        <ProtectedRoute requireAdmin>
                            <ManageQuestions />
                        </ProtectedRoute>
                    }
                />

                {/* Redirect root to login */}
                <Route path="/" element={<Navigate to="/login" replace />} />

                {/* Catch-all: redirect to login */}
                <Route path="*" element={<Navigate to="/login" replace />} />
            </Routes>
        </BrowserRouter>
    );
}

export default App;