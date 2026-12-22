
import jwt from 'jsonwebtoken';
import User from '../models/User.js';

// Verify user authentication
export const protect = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({
                message: 'Not authorized. Token missing.'
            });
        }

        const token = authHeader.split(' ')[1];

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        const user = await User.findById(decoded.id);

        if (!user) {
            return res.status(401).json({
                message: 'User no longer exists.'
            });
        }

        req.user = user;

        next();
    } catch (error) {
        return res.status(401).json({
            message: 'Not authorized. Invalid or expired token.'
        });
    }
};

// Restrict access to administrators
export const adminOnly = (req, res, next) => {
    if (req.user && req.user.role === 'admin') {
        return next();
    }

    return res.status(403).json({
        message: 'Access denied. Admin privileges required.'
    });
};
