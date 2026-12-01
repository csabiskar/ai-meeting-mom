import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import { getEnv } from '../config/env.js';

/**
 * Shared token verifier used by both Express `authenticate` and Socket.IO handshake auth
 * so HTTP and WebSocket authentication rules never drift apart.
 */
export async function getUserFromToken(token) {
  if (!token || typeof token !== 'string') {
    return null;
  }

  try {
    const { JWT_SECRET } = getEnv();
    const payload = jwt.verify(token, JWT_SECRET);

    // Re-load from DB so deleted users or changed roles take effect immediately.
    const user = await User.findById(payload.sub).select('-passwordHash');
    return user || null;
  } catch (err) {
    if (err.name === 'TokenExpiredError' || err.name === 'JsonWebTokenError') {
      return null;
    }
    throw err;
  }
}

export async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const user = await getUserFromToken(token);
    if (!user) {
      return res.status(401).json({ message: 'Invalid or expired token' });
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Forbidden: insufficient permissions' });
    }
    return next();
  };
}
