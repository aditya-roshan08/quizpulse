// Auth Middleware: verify JWT and role checks
const jwt = require('jsonwebtoken');

// verifyToken: reads "Authorization: Bearer <token>"
// Sets req.user = { user_id, role } if valid
exports.verifyToken = (req, res, next) => {
    const authHeader = req.headers.authorization;

    // Check if header exists and starts with "Bearer "
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'No token provided' });
    }

    const token = authHeader.split(' ')[1]; // Extract token after "Bearer "

    try {
        // Verify token with JWT_SECRET
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        // Attach user info to request for use in controllers
        req.user = decoded; // { user_id, role }
        next();
    } catch (err) {
        // Token expired, invalid signature, or malformed
        return res.status(401).json({ message: 'Invalid or expired token' });
    }
};

// isAdmin: only allows users with role "admin"
// Must be used AFTER verifyToken
exports.isAdmin = (req, res, next) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Admin access required' });
    }
    next();
};