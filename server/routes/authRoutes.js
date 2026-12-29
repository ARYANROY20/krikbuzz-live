
import express from 'express';
import { signup, login } from '../controllers/authController.js';
import { loginRateLimiter } from '../middleware/loginRateLimiter.js';

const router = express.Router();

// POST /api/auth/signup
router.post('/signup', signup);

// POST /api/auth/login
router.post('/login', loginRateLimiter, login);

export default router;
